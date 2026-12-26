'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const url=process.env.TEST_DATABASE_URL;
const Pool=url?require('pg').Pool:null;
const {spawn}=require('node:child_process');const net=require('node:net');const http=require('node:http');const crypto=require('node:crypto');const path=require('node:path');const {hashPassword}=url?require('../src/security'):{hashPassword:null};
const {enforceRateLimit}=url?require('../src/rate-limit'):{enforceRateLimit:null};
const suite=test('PostgreSQL integration checks', {skip:!url?'TEST_DATABASE_URL is not configured':false}, async t=>{
  const pool=new Pool({connectionString:url,max:2});
  t.after(async()=>pool.end());
  await t.test('all schema migrations are recorded and critical objects exist',async()=>{
    const q=await pool.query(`SELECT file_name FROM elmagd_schema_migrations ORDER BY file_name`);
    const names=q.rows.map(x=>x.file_name);
    for(const f of ['schema.sql','002_atomic_workflows.sql','003_api_foundation.sql','004_operations_and_audit.sql','005_mobility_lifecycle.sql','006_marketplace_catalog.sql','007_mobility_location.sql','008_platform_projects.sql','009_append_only_audit.sql','010_actor_token_version.sql','011_trip_location_retention.sql','012_project_quotes.sql','013_shared_rate_limits.sql','014_mobility_captain_presence.sql','015_mobility_nearest_dispatch.sql','016_mobility_route_fares.sql','017_mobility_pickup_code.sql'])assert.ok(names.includes(f),`missing migration ${f}`);
    const objects=await pool.query(`SELECT to_regclass('public.actors') actors,to_regclass('public.mobility_trips') trips,to_regclass('public.marketplace_products') products,to_regclass('public.commission_ledger') ledger,to_regprocedure('public.accept_mobility_trip(uuid,uuid)') accept_fn,to_regprocedure('public.dispatch_mobility_trip(uuid)') dispatch_fn,to_regclass('public.mobility_trip_offers') offers,to_regprocedure('public.accrue_service_commission(text,uuid)') commission_fn`);
    for(const [k,v] of Object.entries(objects.rows[0]))assert.ok(v,`missing database object ${k}`);
  });
  await t.test('atomic trip acceptance allows only one captain',async()=>{
    const c=await pool.connect();try{await c.query('BEGIN');
      const customer=await c.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer','Integration customer','active') RETURNING id`);
      const cap1=await c.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain','Integration captain 1','approved') RETURNING id`);
      const cap2=await c.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain','Integration captain 2','approved') RETURNING id`);
      const trip=await c.query(`INSERT INTO mobility_trips(customer_id,pickup,destination) VALUES($1,'{"latitude":30.0444,"longitude":31.2357}'::jsonb,'{}'::jsonb) RETURNING id`,[customer.rows[0].id]);
      await c.query(`INSERT INTO mobility_captain_presence(captain_id,is_online,latitude,longitude,last_seen_at) VALUES($1,true,30.0445,31.2358,now())`,[cap1.rows[0].id]);
      const offer=await c.query(`SELECT (dispatch_mobility_trip($1)).captain_id captain_id`,[trip.rows[0].id]);assert.equal(offer.rows[0].captain_id,cap1.rows[0].id);
      const accepted=await c.query(`SELECT (accept_mobility_trip($1,$2)).state state`,[trip.rows[0].id,cap1.rows[0].id]);assert.equal(accepted.rows[0].state,'accepted');
      await c.query('SAVEPOINT reject_second_captain');await assert.rejects(()=>c.query(`SELECT (accept_mobility_trip($1,$2)).state`,[trip.rows[0].id,cap2.rows[0].id]));await c.query('ROLLBACK TO SAVEPOINT reject_second_captain');await c.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type) VALUES('mobility',$1,$2,'integration.audit')`,[trip.rows[0].id,cap1.rows[0].id]);const event=await c.query(`SELECT id FROM service_events WHERE event_type='integration.audit'`);await c.query('SAVEPOINT reject_event_update');await assert.rejects(()=>c.query(`UPDATE service_events SET event_type='changed' WHERE id=$1`,[event.rows[0].id]));await c.query('ROLLBACK TO SAVEPOINT reject_event_update');await c.query('SAVEPOINT reject_event_truncate');await assert.rejects(()=>c.query('TRUNCATE service_events'));await c.query('ROLLBACK TO SAVEPOINT reject_event_truncate');
    }finally{await c.query('ROLLBACK');c.release();}
  });
  await t.test('nearest dispatch offers closest captain and advances after rejection',async()=>{
    const c=await pool.connect();try{await c.query('BEGIN');
      const customer=await c.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer','Dispatch integration customer','active') RETURNING id`);
      const near=await c.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain','Nearest integration captain','approved') RETURNING id`);
      const next=await c.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain','Next integration captain','approved') RETURNING id`);
      await c.query(`INSERT INTO mobility_captain_presence(captain_id,is_online,latitude,longitude,last_seen_at) VALUES($1,true,30.0445,31.2358,now()),($2,true,30.0500,31.2400,now())`,[near.rows[0].id,next.rows[0].id]);
      const trip=await c.query(`INSERT INTO mobility_trips(customer_id,pickup,destination) VALUES($1,'{"latitude":30.0444,"longitude":31.2357}'::jsonb,'{}'::jsonb) RETURNING id`,[customer.rows[0].id]);
      const first=await c.query(`SELECT (dispatch_mobility_trip($1)).captain_id captain_id`,[trip.rows[0].id]);assert.equal(first.rows[0].captain_id,near.rows[0].id);
      await c.query(`UPDATE mobility_trip_offers SET status='declined',responded_at=now() WHERE trip_id=$1 AND captain_id=$2`,[trip.rows[0].id,near.rows[0].id]);
      const second=await c.query(`SELECT (dispatch_mobility_trip($1)).captain_id captain_id`,[trip.rows[0].id]);assert.equal(second.rows[0].captain_id,next.rows[0].id);
      const accepted=await c.query(`SELECT (accept_mobility_trip($1,$2)).state state`,[trip.rows[0].id,next.rows[0].id]);assert.equal(accepted.rows[0].state,'accepted');
    }finally{await c.query('ROLLBACK');c.release();}
  });
  await t.test('HTTP registration, login, and immediate suspension enforcement',async t=>{
    const probe=net.createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
    const secret='integration-test-secret-012345678901234567890123456789';const routeStub=http.createServer((req,res)=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({code:'Ok',routes:[{distance:12000,duration:900}]}));});await new Promise(resolve=>routeStub.listen(0,'127.0.0.1',resolve));const routePort=routeStub.address().port;const child=spawn(process.execPath,[path.join(__dirname,'../src/server.js')],{env:{...process.env,DATABASE_URL:url,JWT_SECRET:secret,PGSSLMODE:'disable',PORT:String(port),OSRM_BASE_URL:`http://127.0.0.1:${routePort}`},stdio:'ignore'});
    const base=`http://127.0.0.1:${port}`;let ready=false;try{for(let i=0;i<60;i++){if(child.exitCode!==null)throw new Error('API process exited before ready');try{const r=await fetch(base+'/health');if(r.ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,200));}assert.ok(ready,'API did not become ready');
const live=await fetch(base+'/health/live');assert.equal(live.status,200);assert.equal((await live.json()).status,'alive');const readyCheck=await fetch(base+'/health/ready');assert.equal(readyCheck.status,200);const home=await fetch(base+'/');assert.equal(home.status,200);assert.match(home.headers.get('content-security-policy')||'',/frame-ancestors 'none'/);assert.ok(home.headers.get('x-request-id'));for(const route of ['/admin','/portal','/track']){const page=await fetch(base+route);assert.equal(page.status,200,`static route ${route}`);assert.match(page.headers.get('content-type')||'',/text\/html/)}
      const email=`r37-${crypto.randomUUID()}@example.test`,password='Integration-Passphrase-2026!';const reg=await fetch(base+'/v1/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({display_name:'R37 Integration Customer',email,password})});assert.equal(reg.status,201);const created=await reg.json();
      const login=await fetch(base+'/v1/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identity:email,password})});assert.equal(login.status,200);const session=await login.json();
      const me=await fetch(base+'/v1/me',{headers:{authorization:`Bearer ${session.token}`}});assert.equal(me.status,200);
const oldToken=session.token;const changedPassword=await fetch(base+'/v1/auth/change-password',{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${oldToken}`},body:JSON.stringify({current_password:password,new_password:'Integration-New-Passphrase-2026!'})});assert.equal(changedPassword.status,200);session.token=(await changedPassword.json()).token;const oldSession=await fetch(base+'/v1/me',{headers:{authorization:`Bearer ${oldToken}`}});assert.equal(oldSession.status,401);const newSession=await fetch(base+'/v1/me',{headers:{authorization:`Bearer ${session.token}`}});assert.equal(newSession.status,200);
      const request=async(path,method='GET',token=null,data=null,extra={})=>fetch(base+path,{method,headers:{...(data?{'content-type':'application/json'}:{}),...(token?{authorization:`Bearer ${token}`} :{}),...extra},...(data?{body:JSON.stringify(data)}:{})});
      const adminEmail=`r66-admin-${crypto.randomUUID()}@example.test`,adminPassword='Integration-Admin-Passphrase-2026!';const adminHash=await hashPassword(adminPassword);await pool.query(`INSERT INTO actors(kind,display_name,email,state,password_hash) VALUES('admin','R66 Integration Admin',$1,'approved',$2)`,[adminEmail,adminHash]);
      const adminLogin=await fetch(base+'/v1/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identity:adminEmail,password:adminPassword})});assert.equal(adminLogin.status,200);const adminSession=await adminLogin.json();const fareSettings=await request('/v1/admin/mobility/pricing','POST',adminSession.token,{base_fare:20,per_km:5,per_minute:0.5,minimum_fare:30});assert.equal(fareSettings.status,200);
      const applyPartner=async(kind,label)=>{const email=`r66-${kind}-${crypto.randomUUID()}@example.test`,password='Integration-Partner-Passphrase-2026!';const r=await request('/v1/partners/applications','POST',null,{kind,display_name:`R66 ${label}`,email,password});assert.equal(r.status,201);const d=await r.json();const approve=await request(`/v1/admin/actors/${d.application.id}/approve`,'POST',adminSession.token,{});assert.equal(approve.status,200);const login=await request('/v1/auth/login','POST',null,{identity:email,password});assert.equal(login.status,200);return {actor:d.application,session:await login.json()};};
      const captain=await applyPartner('captain','Captain');const availability=await request('/v1/captain/availability','POST',captain.session.token,{online:true,latitude:30.0445,longitude:31.2358});assert.equal(availability.status,200);const estimate=await request('/v1/mobility/estimate?pickup_latitude=30.0444&pickup_longitude=31.2357&destination_latitude=30.05&destination_longitude=31.24','GET',session.token);assert.equal(estimate.status,200);assert.equal((await estimate.json()).quote.fare_amount,87.5);const tripRes=await request('/v1/mobility/trips','POST',session.token,{pickup:{label:'R61 Pickup',latitude:30.0444,longitude:31.2357},destination:{label:'R61 Destination',latitude:30.05,longitude:31.24}},{'Idempotency-Key':`r61-trip-${crypto.randomUUID()}`});assert.equal(tripRes.status,201);const trip=(await tripRes.json()).trip;assert.equal(trip.state,'offered');assert.equal(Number(trip.fare_amount),87.5);assert.equal(trip.distance_meters,12000);assert.equal(trip.duration_seconds,900);const available=await request('/v1/mobility/trips/available','GET',captain.session.token);assert.equal(available.status,200);assert.ok((await available.json()).trips.some(x=>x.id===trip.id));const liveOffer=await pool.query(`SELECT status,expires_at FROM mobility_trip_offers WHERE trip_id=$1 AND captain_id=$2`,[trip.id,captain.actor.id]);assert.equal(liveOffer.rows[0].status,'offered');assert.ok(new Date(liveOffer.rows[0].expires_at)>new Date());const acceptedTrip=await request(`/v1/mobility/trips/${trip.id}/accept`,'POST',captain.session.token,{});assert.equal(acceptedTrip.status,200);const locationUpdate=await request(`/v1/mobility/trips/${trip.id}/location`,'POST',captain.session.token,{latitude:30.0444,longitude:31.2357});assert.equal(locationUpdate.status,200);const locationRead=await request(`/v1/mobility/trips/${trip.id}/location`,'GET',session.token);assert.equal(locationRead.status,200);assert.equal(Number((await locationRead.json()).location.latitude),30.0444);const arriving=await request(`/v1/mobility/trips/${trip.id}/status`,'POST',captain.session.token,{state:'arriving'});assert.equal(arriving.status,200);const pickupCode=await request(`/v1/mobility/trips/${trip.id}/pickup-code`,'GET',session.token);assert.equal(pickupCode.status,200);const code=(await pickupCode.json()).code;assert.match(code,/^\d{6}$/);const captainCannotReadCode=await request(`/v1/mobility/trips/${trip.id}/pickup-code`,'GET',captain.session.token);assert.equal(captainCannotReadCode.status,403);const bypassStart=await request(`/v1/mobility/trips/${trip.id}/status`,'POST',captain.session.token,{state:'in_progress'});assert.equal(bypassStart.status,409);const wrongCode=await request(`/v1/mobility/trips/${trip.id}/start`,'POST',captain.session.token,{code:'000000'});if(code!=='000000')assert.equal(wrongCode.status,403);const started=await request(`/v1/mobility/trips/${trip.id}/start`,'POST',captain.session.token,{code});assert.equal(started.status,200);const completed=await request(`/v1/mobility/trips/${trip.id}/status`,'POST',captain.session.token,{state:'completed'});assert.equal(completed.status,200);const endedLocation=await request(`/v1/mobility/trips/${trip.id}/location`,'GET',session.token);assert.equal(endedLocation.status,404);const cleared=await pool.query(`SELECT captain_lat,captain_lng,captain_location_at FROM mobility_trips WHERE id=$1`,[trip.id]);assert.equal(cleared.rows[0].captain_lat,null);assert.equal(cleared.rows[0].captain_lng,null);
      const projectRes=await fetch(base+'/v1/engineering/projects',{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${session.token}`},body:JSON.stringify({service_group:'engineering',category:'hvac',title:'R46 integration project',description:'Project workflow integration test'})});assert.equal(projectRes.status,201);const project=(await projectRes.json()).project;
      const adminHeaders={'content-type':'application/json',authorization:`Bearer ${adminSession.token}`};
      const merchant=await applyPartner('merchant','Merchant');const storeRes=await request('/v1/marketplace/stores','POST',merchant.session.token,{name:'R53 Test Store',category:'general'});assert.equal(storeRes.status,201);const store=(await storeRes.json()).store;const approveStore=await request(`/v1/admin/marketplace/stores/${store.id}/approve`,'POST',adminSession.token,{});assert.equal(approveStore.status,200);
      const productRes=await request('/v1/marketplace/products','POST',merchant.session.token,{store_id:store.id,name:'R53 Product',category:'test',price:12.50,stock:5});assert.equal(productRes.status,201);const product=(await productRes.json()).product;
      const orderKey=`r53-order-${crypto.randomUUID()}`,orderPayload={store_id:store.id,items:[{product_id:product.id,quantity:2}],subtotal:0,delivery_fee:0};const orderRes=await request('/v1/marketplace/orders','POST',session.token,orderPayload,{'Idempotency-Key':orderKey});assert.equal(orderRes.status,201);const order=(await orderRes.json()).order;assert.equal(Number(order.total_amount),25);
      const duplicateOrder=await request('/v1/marketplace/orders','POST',session.token,orderPayload,{'Idempotency-Key':orderKey});assert.equal(duplicateOrder.status,201);assert.equal((await duplicateOrder.json()).order.id,order.id);
      let stock=await pool.query(`SELECT stock FROM marketplace_products WHERE id=$1`,[product.id]);assert.equal(stock.rows[0].stock,3);
      const cancel=await request(`/v1/marketplace/orders/${order.id}/cancel`,'POST',session.token,{});assert.equal(cancel.status,200);stock=await pool.query(`SELECT stock FROM marketplace_products WHERE id=$1`,[product.id]);assert.equal(stock.rows[0].stock,5);const cancelAgain=await request(`/v1/marketplace/orders/${order.id}/cancel`,'POST',session.token,{});assert.equal(cancelAgain.status,409);
      const carrier=await applyPartner('carrier','Carrier'),courier=await applyPartner('courier','Courier');const rate=await request('/v1/admin/commission-settings','POST',adminSession.token,{service_code:'carrier_delivery',rate_percent:10});assert.equal(rate.status,201);
      const shipmentKey=`r53-shipment-${crypto.randomUUID()}`,shipmentPayload={sender:{name:'Sender'},recipient:{name:'Recipient'},pickup:{label:'Pickup'},destination:{label:'Dropoff'},delivery_fee:20,cod_amount:0};const shipmentRes=await request('/v1/carrier/shipments','POST',carrier.session.token,shipmentPayload,{'Idempotency-Key':shipmentKey});assert.equal(shipmentRes.status,201);const shipment=(await shipmentRes.json()).shipment;
      const duplicateShipment=await request('/v1/carrier/shipments','POST',carrier.session.token,shipmentPayload,{'Idempotency-Key':shipmentKey});assert.equal(duplicateShipment.status,201);assert.equal((await duplicateShipment.json()).shipment.id,shipment.id);
      const assigned=await request('/v1/carrier/shipments/assign','POST',carrier.session.token,{shipment_id:shipment.id,courier_id:courier.actor.id});assert.equal(assigned.status,200);
      for(const state of ['picked_up','in_transit','delivered']){const status=await request(`/v1/carrier/shipments/${shipment.id}/status`,'POST',courier.session.token,{state});assert.equal(status.status,200,`shipment ${state}`);if(state==='delivered'){const result=(await status.json());assert.ok(result.commission);assert.equal(Number(result.commission.commission_amount),2);}}
      const tracking=await request(`/v1/track/${shipment.tracking_code}`);assert.equal(tracking.status,200);assert.equal((await tracking.json()).tracking.state,'delivered');
      const skipped=await fetch(base+`/v1/admin/projects/${project.id}/state`,{method:'POST',headers:adminHeaders,body:JSON.stringify({state:'completed'})});assert.equal(skipped.status,409);
      for(const state of ['under_review','quoted','approved','in_progress','completed']){const update=await fetch(base+`/v1/admin/projects/${project.id}/state`,{method:'POST',headers:adminHeaders,body:JSON.stringify({state})});assert.equal(update.status,200,`project state ${state}`);}
      const mine=await fetch(base+'/v1/engineering/projects/mine',{headers:{authorization:`Bearer ${session.token}`}});assert.equal(mine.status,200);assert.ok((await mine.json()).projects.some(x=>x.id===project.id));
      await pool.query(`UPDATE actors SET state='suspended' WHERE id=$1`,[created.actor.id]);const blocked=await fetch(base+'/v1/me',{headers:{authorization:`Bearer ${session.token}`}});assert.equal(blocked.status,403);assert.equal((await blocked.json()).error,'account_inactive');
    }finally{child.kill('SIGTERM');await new Promise(resolve=>{if(child.exitCode!==null)return resolve();child.once('exit',resolve);setTimeout(resolve,3000)});await new Promise(resolve=>routeStub.close(resolve));}
  });
  await t.test('shared PostgreSQL rate limiter is atomic across concurrent requests and resets after expiry',async()=>{
    const scope=`integration-rate-${crypto.randomUUID()}`;
    const invoke=async(windowMs=60000,max=3)=>{
      const statuses=[];
      const req={socket:{remoteAddress:'198.51.100.42'}};
      const res={setHeader(){}};
      const json=(_res,status,payload)=>statuses.push({status,payload});
      const allowed=await enforceRateLimit({pool,req,res,json},scope,max,windowMs);
      return {allowed,status:statuses[0]?.status};
    };
    const concurrent=await Promise.all(Array.from({length:10},()=>invoke()));
    assert.equal(concurrent.filter(x=>x.allowed).length,3);
    assert.equal(concurrent.filter(x=>x.status===429).length,7);
    const expiryScope=`${scope}-expiry`;
    const invokeExpiry=async()=>{
      const statuses=[];const req={socket:{remoteAddress:'198.51.100.43'}};const res={setHeader(){}};
      const json=(_res,status,payload)=>statuses.push({status,payload});
      const allowed=await enforceRateLimit({pool,req,res,json},expiryScope,1,40);
      return {allowed,status:statuses[0]?.status};
    };
    assert.equal((await invokeExpiry()).allowed,true);
    assert.equal((await invokeExpiry()).status,429);
    await new Promise(resolve=>setTimeout(resolve,80));
    assert.equal((await invokeExpiry()).allowed,true);
  });
  await t.test('commission accrual is idempotent and ledger immutable',async()=>{
    const c=await pool.connect();try{await c.query('BEGIN');
      const customer=await c.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer','Commission customer','active') RETURNING id`);
      const captain=await c.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain','Commission captain','approved') RETURNING id`);
      const trip=await c.query(`INSERT INTO mobility_trips(customer_id,captain_id,pickup,destination,fare_amount,state) VALUES($1,$2,'{}'::jsonb,'{}'::jsonb,100,'completed') RETURNING id`,[customer.rows[0].id,captain.rows[0].id]);
      await c.query(`INSERT INTO service_commission_settings(service_code,rate_percent) VALUES('mobility',5)`);
      const first=await c.query(`SELECT (accrue_service_commission('mobility',$1)).*`,[trip.rows[0].id]);
      const second=await c.query(`SELECT (accrue_service_commission('mobility',$1)).*`,[trip.rows[0].id]);
      assert.equal(first.rows[0].id,second.rows[0].id);assert.equal(Number(first.rows[0].commission_amount),5);
      await c.query('SAVEPOINT reject_ledger_update');await assert.rejects(()=>c.query(`UPDATE commission_ledger SET settlement_state='settled' WHERE id=$1`,[first.rows[0].id]));await c.query('ROLLBACK TO SAVEPOINT reject_ledger_update');await c.query('SAVEPOINT reject_ledger_truncate');await assert.rejects(()=>c.query('TRUNCATE commission_ledger'));await c.query('ROLLBACK TO SAVEPOINT reject_ledger_truncate');
    }finally{await c.query('ROLLBACK');c.release();}
  });
});
