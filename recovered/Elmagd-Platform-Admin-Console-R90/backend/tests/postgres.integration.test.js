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
    for(const f of ['schema.sql','002_atomic_workflows.sql','003_api_foundation.sql','004_operations_and_audit.sql','005_mobility_lifecycle.sql','006_marketplace_catalog.sql','007_mobility_location.sql','008_platform_projects.sql','009_append_only_audit.sql','010_actor_token_version.sql','011_trip_location_retention.sql','012_project_quotes.sql','013_shared_rate_limits.sql','014_mobility_captain_presence.sql','015_mobility_nearest_dispatch.sql','016_mobility_route_fares.sql','017_mobility_pickup_code.sql','018_mobility_cash_ratings.sql','019_mobility_cancellation_incidents.sql','021_mobility_accept_lock_order.sql','022_mobility_accept_requires_online_captain.sql','023_mobility_accept_requires_fresh_presence.sql','024_mobility_accept_serializes_captain_assignments.sql','025_mobility_admin_suspension_guard.sql'])assert.ok(names.includes(f),`missing migration ${f}`);assert.ok(!names.includes('020_captain_documents.sql'),'private document migration must remain unapplied until storage is provisioned');
    const objects=await pool.query(`SELECT to_regclass('public.actors') actors,to_regclass('public.mobility_trips') trips,to_regclass('public.marketplace_products') products,to_regclass('public.commission_ledger') ledger,to_regprocedure('public.accept_mobility_trip(uuid,uuid)') accept_fn,to_regprocedure('public.dispatch_mobility_trip(uuid)') dispatch_fn,to_regclass('public.mobility_trip_offers') offers,to_regclass('public.partner_documents') partner_documents,to_regprocedure('public.accrue_service_commission(text,uuid)') commission_fn`);
    for(const [k,v] of Object.entries(objects.rows[0])){if(k==='partner_documents')assert.equal(v,null,'private document table must not exist before storage provisioning');else assert.ok(v,`missing database object ${k}`);}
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

  await t.test('administrative suspension wins a concurrent acceptance after the shared trip and actor locks',async()=>{
    const adminClient=await pool.connect(),acceptClient=await pool.connect();let customerId=null,captainId=null,tripId=null;
    try{
      const customer=await adminClient.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer','R119 suspension race customer','active') RETURNING id`);customerId=customer.rows[0].id;
      const captain=await adminClient.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain','R119 suspension race captain','approved') RETURNING id`);captainId=captain.rows[0].id;
      await adminClient.query(`INSERT INTO mobility_captain_presence(captain_id,is_online,latitude,longitude,last_seen_at) VALUES($1,true,30.0445,31.2358,now())`,[captainId]);
      const trip=await adminClient.query(`INSERT INTO mobility_trips(customer_id,pickup,destination) VALUES($1,'{"latitude":30.0444,"longitude":31.2357}'::jsonb,'{}'::jsonb) RETURNING id`,[customerId]);tripId=trip.rows[0].id;
      const offer=await adminClient.query(`SELECT (dispatch_mobility_trip($1)).id`,[tripId]);assert.ok(offer.rows[0].id);
      await adminClient.query('BEGIN');
      await adminClient.query('SELECT id FROM mobility_trips WHERE id=$1 FOR UPDATE',[trip.rows[0].id]);
      await adminClient.query('SELECT id FROM actors WHERE id=$1 FOR UPDATE',[captain.rows[0].id]);
      await adminClient.query(`UPDATE actors SET state='suspended',token_version=token_version+1 WHERE id=$1`,[captain.rows[0].id]);
      await adminClient.query(`UPDATE mobility_captain_presence SET is_online=false,latitude=NULL,longitude=NULL WHERE captain_id=$1`,[captain.rows[0].id]);
      await adminClient.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now() WHERE trip_id=$1 AND captain_id=$2 AND status='offered'`,[trip.rows[0].id,captain.rows[0].id]);
      await adminClient.query('SELECT dispatch_mobility_trip($1)',[trip.rows[0].id]);
      const acceptance=acceptClient.query('SELECT (accept_mobility_trip($1,$2)).state',[trip.rows[0].id,captain.rows[0].id]).then(result=>({result}),error=>({error}));
      await new Promise(resolve=>setTimeout(resolve,75));
      await adminClient.query('COMMIT');
      const acceptanceOutcome=await acceptance;assert.equal(acceptanceOutcome.error?.message,'trip_unavailable');
      const state=await adminClient.query('SELECT state,captain_id FROM mobility_trips WHERE id=$1',[trip.rows[0].id]);assert.equal(state.rows[0].state,'requested');assert.equal(state.rows[0].captain_id,null);
    }catch(error){await adminClient.query('ROLLBACK').catch(()=>{});throw error;}
    finally{
      if(tripId){await adminClient.query(`UPDATE mobility_trips SET state='cancelled',captain_id=NULL,updated_at=now() WHERE id=$1`,[tripId]).catch(()=>{});await adminClient.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now() WHERE trip_id=$1 AND status IN ('offered','accepted')`,[tripId]).catch(()=>{});}
      if(captainId)await adminClient.query(`UPDATE mobility_captain_presence SET is_online=false,latitude=NULL,longitude=NULL,updated_at=now() WHERE captain_id=$1`,[captainId]).catch(()=>{});
      if(customerId&&captainId)await adminClient.query(`UPDATE actors SET state='suspended' WHERE id=ANY($1::uuid[])`,[[customerId,captainId]]).catch(()=>{});
      adminClient.release();acceptClient.release();
    }
  });
  await t.test('acceptance wins before administrative suspension and the admin observes the active trip without deadlock',async()=>{
    const adminClient=await pool.connect(),acceptClient=await pool.connect();let customerId=null,captainId=null,tripId=null;
    try{
      const customer=await adminClient.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer','R119 acceptance-first customer','active') RETURNING id`);customerId=customer.rows[0].id;
      const captain=await adminClient.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain','R119 acceptance-first captain','approved') RETURNING id`);captainId=captain.rows[0].id;
      await adminClient.query(`INSERT INTO mobility_captain_presence(captain_id,is_online,latitude,longitude,last_seen_at) VALUES($1,true,30.0445,31.2358,now())`,[captainId]);
      const trip=await adminClient.query(`INSERT INTO mobility_trips(customer_id,pickup,destination) VALUES($1,'{"latitude":30.0444,"longitude":31.2357}'::jsonb,'{}'::jsonb) RETURNING id`,[customerId]);tripId=trip.rows[0].id;
      const offer=await adminClient.query(`SELECT (dispatch_mobility_trip($1)).id`,[tripId]);assert.ok(offer.rows[0].id);
      await acceptClient.query('BEGIN');
      const accepted=await acceptClient.query(`SELECT (accept_mobility_trip($1,$2)).state AS state`,[tripId,captainId]);assert.equal(accepted.rows[0].state,'accepted');
      await adminClient.query('BEGIN');
      const suspensionCheck=adminClient.query(`SELECT t.id,t.state FROM mobility_trips t
        WHERE (t.captain_id=$1 AND t.state IN ('accepted','arriving','in_progress'))
           OR EXISTS(SELECT 1 FROM mobility_trip_offers o WHERE o.trip_id=t.id AND o.captain_id=$1 AND o.status='offered')
        ORDER BY t.id FOR UPDATE OF t`,[captainId]).then(result=>({result}),error=>({error}));
      await new Promise(resolve=>setTimeout(resolve,75));
      await acceptClient.query('COMMIT');
      const check=await suspensionCheck;assert.ifError(check.error);assert.ok(check.result.rows.some(row=>row.id===tripId&&row.state==='accepted'),'admin lock query must observe the accepted trip after waiting for the trip lock');
      const active=await adminClient.query(`SELECT 1 FROM mobility_trips WHERE captain_id=$1 AND state IN ('accepted','arriving','in_progress') LIMIT 1`,[captainId]);assert.equal(active.rowCount,1,'the route must reject suspension with captain_has_active_trip');
      await adminClient.query('ROLLBACK');
      const final=await adminClient.query(`SELECT t.state,t.captain_id,a.state AS actor_state,p.is_online FROM mobility_trips t JOIN actors a ON a.id=$2 JOIN mobility_captain_presence p ON p.captain_id=$2 WHERE t.id=$1`,[tripId,captainId]);
      assert.equal(final.rows[0].state,'accepted');assert.equal(final.rows[0].captain_id,captainId);assert.equal(final.rows[0].actor_state,'approved');assert.equal(final.rows[0].is_online,true);
    }catch(error){await adminClient.query('ROLLBACK').catch(()=>{});await acceptClient.query('ROLLBACK').catch(()=>{});throw error;}
    finally{
      if(tripId){await adminClient.query(`UPDATE mobility_trips SET state='cancelled',captain_id=NULL,updated_at=now() WHERE id=$1`,[tripId]).catch(()=>{});await adminClient.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now() WHERE trip_id=$1 AND status IN ('offered','accepted')`,[tripId]).catch(()=>{});}
      if(captainId)await adminClient.query(`UPDATE mobility_captain_presence SET is_online=false,latitude=NULL,longitude=NULL,updated_at=now() WHERE captain_id=$1`,[captainId]).catch(()=>{});
      if(customerId&&captainId)await adminClient.query(`UPDATE actors SET state='suspended' WHERE id=ANY($1::uuid[])`,[[customerId,captainId]]).catch(()=>{});
      adminClient.release();acceptClient.release();
    }
  });
  await t.test('administrative suspension fences a concurrent dispatch offer through the shared presence lock',async()=>{
    const adminClient=await pool.connect(),dispatchClient=await pool.connect();let customerId=null,captainId=null,tripId=null;
    try{
      const customer=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer','R119 dispatch race customer','active') RETURNING id`);customerId=customer.rows[0].id;
      const captain=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain','R119 dispatch race captain','approved') RETURNING id`);captainId=captain.rows[0].id;
      await pool.query(`INSERT INTO mobility_captain_presence(captain_id,is_online,latitude,longitude,last_seen_at) VALUES($1,true,30.0445,31.2358,now())`,[captainId]);
      const trip=await pool.query(`INSERT INTO mobility_trips(customer_id,pickup,destination) VALUES($1,'{"latitude":30.0444,"longitude":31.2357}'::jsonb,'{}'::jsonb) RETURNING id`,[customerId]);tripId=trip.rows[0].id;

      await dispatchClient.query('BEGIN');
      const dispatched=await dispatchClient.query('SELECT (dispatch_mobility_trip($1)).id AS offer_id',[tripId]);
      assert.ok(dispatched.rows[0].offer_id,'dispatch should hold the captain presence lock while creating its offer');

      await adminClient.query('BEGIN');
      const routeTripLocks=await adminClient.query(`SELECT t.id,t.state FROM mobility_trips t
        WHERE (t.captain_id=$1 AND t.state IN ('accepted','arriving','in_progress'))
           OR EXISTS(SELECT 1 FROM mobility_trip_offers o WHERE o.trip_id=t.id AND o.captain_id=$1 AND o.status='offered')
        ORDER BY t.id FOR UPDATE OF t`,[captainId]);
      assert.equal(routeTripLocks.rowCount,0,'the uncommitted dispatch offer must not be visible to the suspension precheck');
      await adminClient.query('SELECT id FROM actors WHERE id=$1 FOR UPDATE',[captainId]);
      const presenceLock=adminClient.query('SELECT captain_id FROM mobility_captain_presence WHERE captain_id=$1 FOR UPDATE',[captainId]);
      await new Promise(resolve=>setTimeout(resolve,75));
      await dispatchClient.query('COMMIT');
      await presenceLock;
      await adminClient.query(`UPDATE mobility_captain_presence SET is_online=false,latitude=NULL,longitude=NULL,updated_at=now() WHERE captain_id=$1`,[captainId]);
      await adminClient.query(`UPDATE actors SET state='suspended',token_version=token_version+1,updated_at=now() WHERE id=$1`,[captainId]);
      const released=await adminClient.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now() WHERE captain_id=$1 AND status='offered' RETURNING trip_id`,[captainId]);
      for(const row of released.rows)await adminClient.query('SELECT dispatch_mobility_trip($1)',[row.trip_id]);
      await adminClient.query('COMMIT');

      const final=await pool.query(`SELECT t.state,t.captain_id,a.state AS actor_state,p.is_online,p.latitude,p.longitude,
        (SELECT count(*)::int FROM mobility_trip_offers o WHERE o.trip_id=t.id AND o.status='offered' AND o.expires_at>now()) AS live_offers,
        (SELECT status FROM mobility_trip_offers o WHERE o.trip_id=t.id AND o.captain_id=$2 ORDER BY o.offered_at DESC LIMIT 1) AS captain_offer_state
        FROM mobility_trips t JOIN actors a ON a.id=$2 JOIN mobility_captain_presence p ON p.captain_id=$2 WHERE t.id=$1`,[tripId,captainId]);
      assert.equal(final.rows[0].actor_state,'suspended');
      assert.equal(final.rows[0].is_online,false);
      assert.equal(final.rows[0].latitude,null);
      assert.equal(final.rows[0].longitude,null);
      assert.equal(final.rows[0].captain_offer_state,'expired');
      assert.equal(final.rows[0].live_offers,0);
      assert.equal(final.rows[0].state,'requested');
      assert.equal(final.rows[0].captain_id,null);
    }catch(error){await adminClient.query('ROLLBACK').catch(()=>{});await dispatchClient.query('ROLLBACK').catch(()=>{});throw error;}
    finally{
      if(tripId){await pool.query(`UPDATE mobility_trips SET state='cancelled',captain_id=NULL,updated_at=now() WHERE id=$1`,[tripId]).catch(()=>{});await pool.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now() WHERE trip_id=$1 AND status IN ('offered','accepted')`,[tripId]).catch(()=>{});}
      if(captainId)await pool.query(`UPDATE mobility_captain_presence SET is_online=false,latitude=NULL,longitude=NULL,updated_at=now() WHERE captain_id=$1`,[captainId]).catch(()=>{});
      if(customerId&&captainId)await pool.query(`UPDATE actors SET state='suspended' WHERE id=ANY($1::uuid[])`,[[customerId,captainId]]).catch(()=>{});
      adminClient.release();dispatchClient.release();
    }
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
  await t.test('concurrent dispatch assigns separate captains to separate trips',async()=>{
    const suffix=crypto.randomUUID();
    const customers=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer',$1,'active'),('customer',$2,'active') RETURNING id`,[`Concurrent dispatch customer A ${suffix}`,`Concurrent dispatch customer B ${suffix}`]);
    const captains=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain',$1,'approved'),('captain',$2,'approved') RETURNING id`,[`Concurrent dispatch captain A ${suffix}`,`Concurrent dispatch captain B ${suffix}`]);
    const captainIds=captains.rows.map(x=>x.id),customerIds=customers.rows.map(x=>x.id);
    let tripIds=[];
    let first,second;
    try{
      await pool.query(`INSERT INTO mobility_captain_presence(captain_id,is_online,latitude,longitude,last_seen_at) VALUES($1,true,30.0445,31.2358,now()),($2,true,30.0500,31.2400,now())`,captainIds);
      const trips=await pool.query(`INSERT INTO mobility_trips(customer_id,pickup,destination) VALUES($1,'{"latitude":30.0444,"longitude":31.2357}'::jsonb,'{}'::jsonb),($2,'{"latitude":30.0501,"longitude":31.2401}'::jsonb,'{}'::jsonb) RETURNING id`,customerIds);
      tripIds=trips.rows.map(x=>x.id);
      first=await pool.connect();second=await pool.connect();
      await first.query('BEGIN');
      const firstDispatch=await first.query(`SELECT (dispatch_mobility_trip($1)).captain_id AS captain_id`,[tripIds[0]]);
      assert.ok(firstDispatch.rows[0].captain_id);
      await second.query('BEGIN');
      const secondDispatch=await second.query(`SELECT (dispatch_mobility_trip($1)).captain_id AS captain_id`,[tripIds[1]]);
      assert.ok(secondDispatch.rows[0].captain_id);
      assert.notEqual(secondDispatch.rows[0].captain_id,firstDispatch.rows[0].captain_id,'a captain locked by another in-flight dispatch must not be assigned twice');
      await first.query('COMMIT');
      await second.query('COMMIT');
      first.release();first=null;second.release();second=null;
      const offers=await pool.query(`SELECT trip_id,captain_id,status FROM mobility_trip_offers WHERE trip_id=ANY($1::uuid[]) ORDER BY trip_id`,[tripIds]);
      assert.equal(offers.rowCount,2);
      assert.deepEqual(new Set(offers.rows.map(x=>x.captain_id)).size,2);
      assert.ok(offers.rows.every(x=>x.status==='offered'));
    }finally{
      if(first){await first.query('ROLLBACK').catch(()=>{});first.release();}
      if(second){await second.query('ROLLBACK').catch(()=>{});second.release();}
      if(tripIds.length){
        await pool.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now() WHERE trip_id=ANY($1::uuid[]) AND status='offered'`,[tripIds]);
        await pool.query(`UPDATE mobility_trips SET state='cancelled',updated_at=now() WHERE id=ANY($1::uuid[]) AND state IN ('requested','offered')`,[tripIds]);
      }
      await pool.query(`UPDATE mobility_captain_presence SET is_online=false,updated_at=now() WHERE captain_id=ANY($1::uuid[])`,[captainIds]);
      await pool.query(`UPDATE actors SET state='suspended' WHERE id=ANY($1::uuid[])`,[customerIds.concat(captainIds)]);
    }
  });
  await t.test('one captain cannot hold simultaneous live offers across concurrent trips and becomes eligible after rejection',async()=>{
    const suffix=crypto.randomUUID();
    const customer=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer',$1,'active'),('customer',$2,'active') RETURNING id`,[`Single-captain dispatch customer A ${suffix}`,`Single-captain dispatch customer B ${suffix}`]);
    const captain=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain',$1,'approved') RETURNING id`,[`Single-captain dispatch captain ${suffix}`]);
    const captainId=captain.rows[0].id,customerIds=customer.rows.map(x=>x.id);
    let tripIds=[],first,second;
    try{
      await pool.query(`INSERT INTO mobility_captain_presence(captain_id,is_online,latitude,longitude,last_seen_at) VALUES($1,true,30.0445,31.2358,now())`,[captainId]);
      const trips=await pool.query(`INSERT INTO mobility_trips(customer_id,pickup,destination) VALUES($1,'{"latitude":30.0444,"longitude":31.2357}'::jsonb,'{}'::jsonb),($2,'{"latitude":30.0501,"longitude":31.2401}'::jsonb,'{}'::jsonb) RETURNING id`,customerIds);
      tripIds=trips.rows.map(x=>x.id);
      first=await pool.connect();second=await pool.connect();
      await first.query('BEGIN');
      const firstDispatch=await first.query(`SELECT (dispatch_mobility_trip($1)).captain_id AS captain_id`,[tripIds[0]]);
      assert.equal(firstDispatch.rows[0].captain_id,captainId);
      await second.query('BEGIN');
      const concurrentSecond=await second.query(`SELECT (dispatch_mobility_trip($1)).captain_id AS captain_id`,[tripIds[1]]);
      assert.equal(concurrentSecond.rows[0].captain_id,null,'SKIP LOCKED must not allocate the same captain while the first dispatch holds presence lock');
      await second.query('COMMIT');second.release();second=null;
      await first.query('COMMIT');first.release();first=null;
      const blocked=await pool.query(`SELECT count(*)::int AS count FROM mobility_trip_offers WHERE captain_id=$1 AND status='offered' AND expires_at>now()`,[captainId]);
      assert.equal(blocked.rows[0].count,1);
      const stillBlocked=await pool.query(`SELECT (dispatch_mobility_trip($1)).captain_id AS captain_id`,[tripIds[1]]);
      assert.equal(stillBlocked.rows[0].captain_id,null,'an existing unexpired offer must keep the captain unavailable for another trip');
      await pool.query(`UPDATE mobility_trip_offers SET status='declined',responded_at=now() WHERE trip_id=$1 AND captain_id=$2 AND status='offered'`,[tripIds[0],captainId]);
      const afterReject=await pool.query(`SELECT (dispatch_mobility_trip($1)).captain_id AS captain_id`,[tripIds[1]]);
      assert.equal(afterReject.rows[0].captain_id,captainId,'a rejected offer must release the captain for the next requested trip');
      const active=await pool.query(`SELECT count(*)::int AS count FROM mobility_trip_offers WHERE captain_id=$1 AND status='offered' AND expires_at>now()`,[captainId]);
      assert.equal(active.rows[0].count,1);
    }finally{
      if(first){await first.query('ROLLBACK').catch(()=>{});first.release();}
      if(second){await second.query('ROLLBACK').catch(()=>{});second.release();}
      if(tripIds.length){
        await pool.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now() WHERE trip_id=ANY($1::uuid[]) AND status='offered'`,[tripIds]);
        await pool.query(`UPDATE mobility_trips SET state='cancelled',updated_at=now() WHERE id=ANY($1::uuid[]) AND state IN ('requested','offered')`,[tripIds]);
      }
      await pool.query(`UPDATE mobility_captain_presence SET is_online=false,updated_at=now() WHERE captain_id=$1`,[captainId]);
      await pool.query(`UPDATE actors SET state='suspended' WHERE id=ANY($1::uuid[])`,[customerIds.concat([captainId])]);
    }
  });
  await t.test('acceptance and rejection use a consistent trip-before-offer lock order',async()=>{
    const suffix=crypto.randomUUID();
    const customer=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer',$1,'active') RETURNING id`,[`Lock-order customer ${suffix}`]);
    const captain=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain',$1,'approved') RETURNING id`,[`Lock-order captain ${suffix}`]);
    const captainId=captain.rows[0].id;
    let tripId=null,first,second;
    try{
      await pool.query(`INSERT INTO mobility_captain_presence(captain_id,is_online,latitude,longitude,last_seen_at) VALUES($1,true,30.0445,31.2358,now())`,[captainId]);
      const trip=await pool.query(`INSERT INTO mobility_trips(customer_id,pickup,destination) VALUES($1,'{"latitude":30.0444,"longitude":31.2357}'::jsonb,'{}'::jsonb) RETURNING id`,[customer.rows[0].id]);
      tripId=trip.rows[0].id;
      const dispatched=await pool.query(`SELECT (dispatch_mobility_trip($1)).captain_id AS captain_id`,[tripId]);
      assert.equal(dispatched.rows[0].captain_id,captainId);
      first=await pool.connect();second=await pool.connect();
      await first.query('BEGIN');
      await first.query('SELECT id FROM mobility_trips WHERE id=$1 FOR UPDATE',[tripId]);
      await second.query('BEGIN');
      const accepting=second.query(`SELECT (accept_mobility_trip($1,$2)).state`,[tripId,captainId]).then(()=>null,error=>error);
      await new Promise(resolve=>setTimeout(resolve,75));
      await first.query(`UPDATE mobility_trip_offers SET status='declined',responded_at=now() WHERE trip_id=$1 AND captain_id=$2 AND status='offered'`,[tripId,captainId]);
      await first.query('COMMIT');first.release();first=null;
      const error=await accepting;
      assert.ok(error,'acceptance must fail after the competing rejection commits');
      assert.equal(error.message,'captain_offer_not_active');
      await second.query('ROLLBACK');second.release();second=null;
      const state=await pool.query(`SELECT state,captain_id FROM mobility_trips WHERE id=$1`,[tripId]);
      assert.equal(state.rows[0].state,'offered');
      assert.equal(state.rows[0].captain_id,null);
    }finally{
      if(first){await first.query('ROLLBACK').catch(()=>{});first.release();}
      if(second){await second.query('ROLLBACK').catch(()=>{});second.release();}
      if(tripId)await pool.query(`UPDATE mobility_trips SET state='cancelled',updated_at=now() WHERE id=$1 AND state IN ('requested','offered')`,[tripId]);
      if(tripId)await pool.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now() WHERE trip_id=$1 AND status='offered'`,[tripId]);
      await pool.query(`UPDATE mobility_captain_presence SET is_online=false,updated_at=now() WHERE captain_id=$1`,[captainId]);
      await pool.query(`UPDATE actors SET state='suspended' WHERE id=ANY($1::uuid[])`,[[customer.rows[0].id,captainId]]);
    }
  });
  await t.test('concurrent acceptance cannot create overlapping captain assignments',async()=>{
    const suffix=crypto.randomUUID();
    const customers=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer',$1,'active'),('customer',$2,'active') RETURNING id`,[`Concurrent-accept customer A ${suffix}`,`Concurrent-accept customer B ${suffix}`]);
    const captain=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain',$1,'approved') RETURNING id`,[`Concurrent-accept captain ${suffix}`]);
    const customerIds=customers.rows.map(x=>x.id),captainId=captain.rows[0].id;
    let tripIds=[],first,second;
    try{
      await pool.query(`INSERT INTO mobility_captain_presence(captain_id,is_online,latitude,longitude,last_seen_at) VALUES($1,true,30.0445,31.2358,now())`,[captainId]);
      const trips=await pool.query(`INSERT INTO mobility_trips(customer_id,pickup,destination,state) VALUES($1,'{"latitude":30.0444,"longitude":31.2357}'::jsonb,'{}'::jsonb,'offered'),($2,'{"latitude":30.0501,"longitude":31.2401}'::jsonb,'{}'::jsonb,'offered') RETURNING id`,customerIds);
      tripIds=trips.rows.map(x=>x.id);
      await pool.query(`INSERT INTO mobility_trip_offers(trip_id,captain_id,distance_meters,status,expires_at) VALUES($1,$3,10,'offered',now()+interval '30 seconds'),($2,$3,20,'offered',now()+interval '30 seconds')`,[tripIds[0],tripIds[1],captainId]);
      first=await pool.connect();second=await pool.connect();
      await first.query('BEGIN');
      const firstAttempt=first.query(`SELECT (accept_mobility_trip($1,$2)).state`,[tripIds[0],captainId]).then(()=>null,error=>error);
      const firstError=await firstAttempt;
      assert.ok(firstError,'first acceptance must detect the competing live offer');
      assert.equal(firstError.message,'captain_has_other_offer');
      await second.query('BEGIN');
      const secondAttempt=second.query(`SELECT (accept_mobility_trip($1,$2)).state`,[tripIds[1],captainId]).then(()=>null,error=>error);
      await new Promise(resolve=>setTimeout(resolve,75));
      await first.query('ROLLBACK');first.release();first=null;
      const secondError=await secondAttempt;
      assert.ok(secondError,'second acceptance must also be rejected after acquiring the captain lock');
      assert.equal(secondError.message,'captain_has_other_offer');
      await second.query('ROLLBACK');second.release();second=null;

      await pool.query(`UPDATE mobility_trip_offers SET status='declined',responded_at=now() WHERE trip_id=$1 AND captain_id=$2`,[tripIds[1],captainId]);
      const accepted=await pool.query(`SELECT (accept_mobility_trip($1,$2)).state AS state`,[tripIds[0],captainId]);
      assert.equal(accepted.rows[0].state,'accepted');
      await pool.query(`UPDATE mobility_trip_offers SET status='offered',responded_at=NULL,expires_at=now()+interval '30 seconds' WHERE trip_id=$1 AND captain_id=$2`,[tripIds[1],captainId]);
      await assert.rejects(
        ()=>pool.query(`SELECT (accept_mobility_trip($1,$2)).state`,[tripIds[1],captainId]),
        error=>error.message==='captain_already_assigned'
      );
      const states=await pool.query(`SELECT id,state,captain_id FROM mobility_trips WHERE id=ANY($1::uuid[]) ORDER BY id`,[tripIds]);
      assert.equal(states.rows.filter(x=>x.state==='accepted'&&x.captain_id===captainId).length,1);
    }finally{
      if(first){await first.query('ROLLBACK').catch(()=>{});first.release();}
      if(second){await second.query('ROLLBACK').catch(()=>{});second.release();}
      if(tripIds.length){
        await pool.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now() WHERE trip_id=ANY($1::uuid[]) AND status IN ('offered','accepted')`,[tripIds]);
        await pool.query(`UPDATE mobility_trips SET captain_id=NULL,state='cancelled',updated_at=now() WHERE id=ANY($1::uuid[])`,[tripIds]);
      }
      await pool.query(`UPDATE mobility_captain_presence SET is_online=false,updated_at=now() WHERE captain_id=$1`,[captainId]);
      await pool.query(`UPDATE actors SET state='suspended' WHERE id=ANY($1::uuid[])`,[customerIds.concat([captainId])]);
    }
  });
  await t.test('offline captain cannot accept an outstanding offer during availability shutdown',async()=>{
    const suffix=crypto.randomUUID();
    const customer=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer',$1,'active') RETURNING id`,[`Offline-accept customer ${suffix}`]);
    const captain=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain',$1,'approved') RETURNING id`,[`Offline-accept captain ${suffix}`]);
    const customerId=customer.rows[0].id,captainId=captain.rows[0].id;
    let tripId=null;
    try{
      await pool.query(`INSERT INTO mobility_captain_presence(captain_id,is_online,latitude,longitude,last_seen_at) VALUES($1,true,30.0445,31.2358,now())`,[captainId]);
      const trip=await pool.query(`INSERT INTO mobility_trips(customer_id,pickup,destination) VALUES($1,'{"latitude":30.0444,"longitude":31.2357}'::jsonb,'{}'::jsonb) RETURNING id`,[customerId]);
      tripId=trip.rows[0].id;
      const dispatched=await pool.query(`SELECT (dispatch_mobility_trip($1)).captain_id AS captain_id`,[tripId]);
      assert.equal(dispatched.rows[0].captain_id,captainId);
      await pool.query(`UPDATE mobility_captain_presence SET is_online=false,updated_at=now() WHERE captain_id=$1`,[captainId]);
      await assert.rejects(
        ()=>pool.query(`SELECT (accept_mobility_trip($1,$2)).state`,[tripId,captainId]),
        error=>error.message==='captain_not_online'
      );
      const final=await pool.query(`SELECT t.state,t.captain_id,o.status FROM mobility_trips t JOIN mobility_trip_offers o ON o.trip_id=t.id WHERE t.id=$1`,[tripId]);
      assert.equal(final.rows[0].state,'offered');
      assert.equal(final.rows[0].captain_id,null);
      assert.equal(final.rows[0].status,'offered','the offline gate must reject acceptance even before the availability handler expires the offer');
    }finally{
      if(tripId)await pool.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now() WHERE trip_id=$1 AND status='offered'`,[tripId]);
      if(tripId)await pool.query(`UPDATE mobility_trips SET state='cancelled',updated_at=now() WHERE id=$1 AND state IN ('requested','offered')`,[tripId]);
      await pool.query(`UPDATE mobility_captain_presence SET is_online=false,updated_at=now() WHERE captain_id=$1`,[captainId]);
      await pool.query(`UPDATE actors SET state='suspended' WHERE id=ANY($1::uuid[])`,[[customerId,captainId]]);
    }
  });
  await t.test('offline transition cannot deadlock acceptance while expiring a captain offer',async()=>{
    const suffix=crypto.randomUUID();
    const customer=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer',$1,'active') RETURNING id`,[`Offline-race customer ${suffix}`]);
    const captain=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain',$1,'approved') RETURNING id`,[`Offline-race captain ${suffix}`]);
    const customerId=customer.rows[0].id,captainId=captain.rows[0].id;
    let tripId=null,offlineTx,acceptTx;
    try{
      await pool.query(`INSERT INTO mobility_captain_presence(captain_id,is_online,latitude,longitude,last_seen_at) VALUES($1,true,30.0445,31.2358,now())`,[captainId]);
      const trip=await pool.query(`INSERT INTO mobility_trips(customer_id,pickup,destination) VALUES($1,'{"latitude":30.0444,"longitude":31.2357}'::jsonb,'{}'::jsonb) RETURNING id`,[customerId]);
      tripId=trip.rows[0].id;
      const dispatched=await pool.query(`SELECT (dispatch_mobility_trip($1)).captain_id AS captain_id`,[tripId]);
      assert.equal(dispatched.rows[0].captain_id,captainId);
      offlineTx=await pool.connect();acceptTx=await pool.connect();
      await offlineTx.query('BEGIN');
      await offlineTx.query(`UPDATE mobility_captain_presence SET is_online=false,updated_at=now() WHERE captain_id=$1`,[captainId]);
      await acceptTx.query('BEGIN');
      const accepting=acceptTx.query(`SELECT (accept_mobility_trip($1,$2)).state`,[tripId,captainId]).then(()=>null,error=>error);
      await new Promise(resolve=>setTimeout(resolve,75));
      await offlineTx.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now() WHERE trip_id=$1 AND captain_id=$2 AND status='offered'`,[tripId,captainId]);
      await offlineTx.query('COMMIT');offlineTx.release();offlineTx=null;
      const error=await accepting;
      assert.ok(error,'acceptance must reject after the offline transition commits');
      assert.equal(error.message,'captain_not_online');
      await acceptTx.query('ROLLBACK');acceptTx.release();acceptTx=null;
      const final=await pool.query(`SELECT t.state,t.captain_id,o.status,p.is_online FROM mobility_trips t JOIN mobility_trip_offers o ON o.trip_id=t.id JOIN mobility_captain_presence p ON p.captain_id=$2 WHERE t.id=$1`,[tripId,captainId]);
      assert.equal(final.rows[0].captain_id,null);
      assert.equal(final.rows[0].status,'expired');
      assert.equal(final.rows[0].is_online,false);
    }finally{
      if(offlineTx){await offlineTx.query('ROLLBACK').catch(()=>{});offlineTx.release();}
      if(acceptTx){await acceptTx.query('ROLLBACK').catch(()=>{});acceptTx.release();}
      if(tripId)await pool.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now() WHERE trip_id=$1 AND status IN ('offered','accepted')`,[tripId]);
      if(tripId)await pool.query(`UPDATE mobility_trips SET captain_id=NULL,state='cancelled',updated_at=now() WHERE id=$1`,[tripId]);
      await pool.query(`UPDATE mobility_captain_presence SET is_online=false,updated_at=now() WHERE captain_id=$1`,[captainId]);
      await pool.query(`UPDATE actors SET state='suspended' WHERE id=ANY($1::uuid[])`,[[customerId,captainId]]);
    }
  });
  await t.test('expiry dispatch wins cleanly over a waiting captain acceptance',async()=>{
    const suffix=crypto.randomUUID();
    const customer=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer',$1,'active') RETURNING id`,[`Expiry-race customer ${suffix}`]);
    const captain=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain',$1,'approved') RETURNING id`,[`Expiry-race captain ${suffix}`]);
    const customerId=customer.rows[0].id,captainId=captain.rows[0].id;
    let tripId=null,expiryTx,acceptTx;
    try{
      await pool.query(`INSERT INTO mobility_captain_presence(captain_id,is_online,latitude,longitude,last_seen_at) VALUES($1,true,30.0445,31.2358,now())`,[captainId]);
      const trip=await pool.query(`INSERT INTO mobility_trips(customer_id,pickup,destination) VALUES($1,'{"latitude":30.0444,"longitude":31.2357}'::jsonb,'{}'::jsonb) RETURNING id`,[customerId]);
      tripId=trip.rows[0].id;
      const dispatched=await pool.query(`SELECT (dispatch_mobility_trip($1)).captain_id AS captain_id`,[tripId]);
      assert.equal(dispatched.rows[0].captain_id,captainId);
      await pool.query(`UPDATE mobility_trip_offers SET offered_at=now()-interval '2 seconds',expires_at=now()-interval '1 second' WHERE trip_id=$1 AND captain_id=$2 AND status='offered'`,[tripId,captainId]);
      expiryTx=await pool.connect();acceptTx=await pool.connect();
      await expiryTx.query('BEGIN');
      await expiryTx.query('SELECT id FROM mobility_trips WHERE id=$1 FOR UPDATE',[tripId]);
      await expiryTx.query('SELECT dispatch_mobility_trip($1)',[tripId]);
      await acceptTx.query('BEGIN');
      const accepting=acceptTx.query(`SELECT (accept_mobility_trip($1,$2)).state`,[tripId,captainId]).then(()=>null,error=>error);
      await new Promise(resolve=>setTimeout(resolve,75));
      await expiryTx.query('COMMIT');expiryTx.release();expiryTx=null;
      const error=await accepting;
      assert.ok(error,'acceptance must fail after the expiry dispatch commits');
      assert.equal(error.message,'trip_unavailable');
      await acceptTx.query('ROLLBACK');acceptTx.release();acceptTx=null;
      const final=await pool.query(`SELECT t.state,t.captain_id,o.status FROM mobility_trips t JOIN mobility_trip_offers o ON o.trip_id=t.id WHERE t.id=$1`,[tripId]);
      assert.equal(final.rows[0].state,'requested');
      assert.equal(final.rows[0].captain_id,null);
      assert.equal(final.rows[0].status,'expired');
    }finally{
      if(expiryTx){await expiryTx.query('ROLLBACK').catch(()=>{});expiryTx.release();}
      if(acceptTx){await acceptTx.query('ROLLBACK').catch(()=>{});acceptTx.release();}
      if(tripId)await pool.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now() WHERE trip_id=$1 AND status IN ('offered','accepted')`,[tripId]);
      if(tripId)await pool.query(`UPDATE mobility_trips SET captain_id=NULL,state='cancelled',updated_at=now() WHERE id=$1`,[tripId]);
      await pool.query(`UPDATE mobility_captain_presence SET is_online=false,updated_at=now() WHERE captain_id=$1`,[captainId]);
      await pool.query(`UPDATE actors SET state='suspended' WHERE id=ANY($1::uuid[])`,[[customerId,captainId]]);
    }
  });
  await t.test('dispatch excludes stale captain presence and selects a fresh captain',async()=>{
    const suffix=crypto.randomUUID();
    const customer=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer',$1,'active') RETURNING id`,[`Stale-dispatch customer ${suffix}`]);
    const captains=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain',$1,'approved'),('captain',$2,'approved') RETURNING id`,[`Stale-dispatch stale ${suffix}`,`Stale-dispatch fresh ${suffix}`]);
    const customerId=customer.rows[0].id,staleId=captains.rows[0].id,freshId=captains.rows[1].id;
    let tripId=null;
    try{
      await pool.query(`INSERT INTO mobility_captain_presence(captain_id,is_online,latitude,longitude,last_seen_at) VALUES($1,true,30.0445,31.2358,now()-interval '2 minutes'),($2,true,30.0446,31.2359,now())`,[staleId,freshId]);
      const trip=await pool.query(`INSERT INTO mobility_trips(customer_id,pickup,destination) VALUES($1,'{"latitude":30.0444,"longitude":31.2357}'::jsonb,'{}'::jsonb) RETURNING id`,[customerId]);
      tripId=trip.rows[0].id;
      const dispatched=await pool.query(`SELECT (dispatch_mobility_trip($1)).captain_id AS captain_id`,[tripId]);
      assert.equal(dispatched.rows[0].captain_id,freshId,'a captain whose heartbeat is older than 90 seconds must not receive a new offer');
      const staleOffers=await pool.query(`SELECT count(*)::int AS count FROM mobility_trip_offers WHERE trip_id=$1 AND captain_id=$2`,[tripId,staleId]);
      assert.equal(staleOffers.rows[0].count,0);
    }finally{
      if(tripId){
        await pool.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now() WHERE trip_id=$1 AND status='offered'`,[tripId]);
        await pool.query(`UPDATE mobility_trips SET state='cancelled',updated_at=now() WHERE id=$1 AND state IN ('requested','offered')`,[tripId]);
      }
      await pool.query(`UPDATE mobility_captain_presence SET is_online=false,updated_at=now() WHERE captain_id=ANY($1::uuid[])`,[[staleId,freshId]]);
      await pool.query(`UPDATE actors SET state='suspended' WHERE id=ANY($1::uuid[])`,[[customerId,staleId,freshId]]);
    }
  });
  await t.test('concurrent expiry sweepers cannot create duplicate offers for one trip',async()=>{
    const suffix=crypto.randomUUID();
    const customer=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer',$1,'active') RETURNING id`,[`Concurrent-sweep customer ${suffix}`]);
    const captains=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain',$1,'approved'),('captain',$2,'approved'),('captain',$3,'approved') RETURNING id`,[`Concurrent-sweep first ${suffix}`,`Concurrent-sweep second ${suffix}`,`Concurrent-sweep third ${suffix}`]);
    const customerId=customer.rows[0].id,captainIds=captains.rows.map(x=>x.id);
    let tripId=null,first,second;
    try{
      await pool.query(`INSERT INTO mobility_captain_presence(captain_id,is_online,latitude,longitude,last_seen_at) VALUES($1,true,30.0445,31.2358,now()),($2,true,30.0450,31.2360,now()),($3,true,30.0460,31.2370,now())`,captainIds);
      const trip=await pool.query(`INSERT INTO mobility_trips(customer_id,pickup,destination) VALUES($1,'{"latitude":30.0444,"longitude":31.2357}'::jsonb,'{}'::jsonb) RETURNING id`,[customerId]);
      tripId=trip.rows[0].id;
      const initial=await pool.query(`SELECT (dispatch_mobility_trip($1)).captain_id AS captain_id`,[tripId]);
      assert.equal(initial.rows[0].captain_id,captainIds[0]);
      await pool.query(`UPDATE mobility_trip_offers SET offered_at=now()-interval '2 seconds',expires_at=now()-interval '1 second' WHERE trip_id=$1 AND captain_id=$2 AND status='offered'`,[tripId,captainIds[0]]);
      first=await pool.connect();second=await pool.connect();
      await first.query('BEGIN');await second.query('BEGIN');
      const firstSweep=await first.query(`SELECT dispatch_expired_mobility_offers() AS count`);
      assert.equal(Number(firstSweep.rows[0].count),1);
      const secondPending=second.query(`SELECT dispatch_expired_mobility_offers() AS count`);
      await new Promise(resolve=>setTimeout(resolve,75));
      await first.query('COMMIT');first.release();first=null;
      await secondPending;
      await second.query('COMMIT');second.release();second=null;
      const offers=await pool.query(`SELECT captain_id,status FROM mobility_trip_offers WHERE trip_id=$1 ORDER BY offered_at`,[tripId]);
      assert.equal(offers.rowCount,2,'only the original expired offer and one replacement may exist');
      assert.equal(offers.rows[0].status,'expired');
      assert.equal(offers.rows[1].status,'offered');
      const active=await pool.query(`SELECT count(*)::int AS count FROM mobility_trip_offers WHERE trip_id=$1 AND status='offered' AND expires_at>now()`,[tripId]);
      assert.equal(active.rows[0].count,1);
    }finally{
      if(first){await first.query('ROLLBACK').catch(()=>{});first.release();}
      if(second){await second.query('ROLLBACK').catch(()=>{});second.release();}
      if(tripId)await pool.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now() WHERE trip_id=$1 AND status='offered'`,[tripId]);
      if(tripId)await pool.query(`UPDATE mobility_trips SET state='cancelled',updated_at=now() WHERE id=$1 AND state IN ('requested','offered')`,[tripId]);
      await pool.query(`UPDATE mobility_captain_presence SET is_online=false,updated_at=now() WHERE captain_id=ANY($1::uuid[])`,[captainIds]);
      await pool.query(`UPDATE actors SET state='suspended' WHERE id=ANY($1::uuid[])`,[[customerId,...captainIds]]);
    }
  });
  await t.test('stale captain heartbeat cannot accept a still-open offer',async()=>{
    const suffix=crypto.randomUUID();
    const customer=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer',$1,'active') RETURNING id`,[`Stale-accept customer ${suffix}`]);
    const captain=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain',$1,'approved') RETURNING id`,[`Stale-accept captain ${suffix}`]);
    const customerId=customer.rows[0].id,captainId=captain.rows[0].id;
    let tripId=null;
    try{
      await pool.query(`INSERT INTO mobility_captain_presence(captain_id,is_online,latitude,longitude,last_seen_at) VALUES($1,true,30.0445,31.2358,now()-interval '2 minutes')`,[captainId]);
      const trip=await pool.query(`INSERT INTO mobility_trips(customer_id,pickup,destination,state) VALUES($1,'{"latitude":30.0444,"longitude":31.2357}'::jsonb,'{}'::jsonb,'offered') RETURNING id`,[customerId]);
      tripId=trip.rows[0].id;
      await pool.query(`INSERT INTO mobility_trip_offers(trip_id,captain_id,distance_meters,status,offered_at,expires_at) VALUES($1,$2,10,'offered',now(),now()+interval '1 minute')`,[tripId,captainId]);
      await assert.rejects(
        ()=>pool.query(`SELECT (accept_mobility_trip($1,$2)).state`,[tripId,captainId]),
        error=>error.message==='captain_not_online'
      );
      const final=await pool.query(`SELECT t.state,t.captain_id,o.status FROM mobility_trips t JOIN mobility_trip_offers o ON o.trip_id=t.id WHERE t.id=$1`,[tripId]);
      assert.equal(final.rows[0].state,'offered');
      assert.equal(final.rows[0].captain_id,null);
      assert.equal(final.rows[0].status,'offered');
    }finally{
      if(tripId)await pool.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now() WHERE trip_id=$1 AND status='offered'`,[tripId]);
      if(tripId)await pool.query(`UPDATE mobility_trips SET state='cancelled',updated_at=now() WHERE id=$1 AND state IN ('requested','offered')`,[tripId]);
      await pool.query(`UPDATE mobility_captain_presence SET is_online=false,updated_at=now() WHERE captain_id=$1`,[captainId]);
      await pool.query(`UPDATE actors SET state='suspended' WHERE id=ANY($1::uuid[])`,[[customerId,captainId]]);
    }
  });
  await t.test('expired offer is reassigned away from stale presence to a fresh captain',async()=>{
    const suffix=crypto.randomUUID();
    const customer=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer',$1,'active') RETURNING id`,[`Stale-redispatch customer ${suffix}`]);
    const captains=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain',$1,'approved'),('captain',$2,'approved') RETURNING id`,[`Stale-redispatch offline ${suffix}`,`Stale-redispatch fresh ${suffix}`]);
    const customerId=customer.rows[0].id,staleId=captains.rows[0].id,freshId=captains.rows[1].id;
    let tripId=null;
    try{
      await pool.query(`INSERT INTO mobility_captain_presence(captain_id,is_online,latitude,longitude,last_seen_at) VALUES($1,true,30.0445,31.2358,now()-interval '2 minutes'),($2,true,30.0450,31.2360,now())`,[staleId,freshId]);
      const trip=await pool.query(`INSERT INTO mobility_trips(customer_id,pickup,destination,state) VALUES($1,'{"latitude":30.0444,"longitude":31.2357}'::jsonb,'{}'::jsonb,'offered') RETURNING id`,[customerId]);
      tripId=trip.rows[0].id;
      await pool.query(`INSERT INTO mobility_trip_offers(trip_id,captain_id,distance_meters,status,offered_at,expires_at) VALUES($1,$2,10,'offered',now()-interval '2 minutes',now()-interval '1 minute')`,[tripId,staleId]);
      const count=await pool.query(`SELECT dispatch_expired_mobility_offers() AS count`);
      assert.equal(Number(count.rows[0].count),1);
      const offers=await pool.query(`SELECT captain_id,status FROM mobility_trip_offers WHERE trip_id=$1 ORDER BY offered_at`,[tripId]);
      assert.equal(offers.rows.length,2);
      assert.equal(offers.rows[0].captain_id,staleId);
      assert.equal(offers.rows[0].status,'expired');
      assert.equal(offers.rows[1].captain_id,freshId);
      assert.equal(offers.rows[1].status,'offered');
    }finally{
      if(tripId)await pool.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now() WHERE trip_id=$1 AND status='offered'`,[tripId]);
      if(tripId)await pool.query(`UPDATE mobility_trips SET state='cancelled',updated_at=now() WHERE id=$1 AND state IN ('requested','offered')`,[tripId]);
      await pool.query(`UPDATE mobility_captain_presence SET is_online=false,updated_at=now() WHERE captain_id=ANY($1::uuid[])`,[[staleId,freshId]]);
      await pool.query(`UPDATE actors SET state='suspended' WHERE id=ANY($1::uuid[])`,[[customerId,staleId,freshId]]);
    }
  });
  await t.test('customer cancellation wins cleanly over a concurrent captain acceptance',async()=>{
    const suffix=crypto.randomUUID();
    const customer=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer',$1,'active') RETURNING id`,[`Cancel-vs-accept customer ${suffix}`]);
    const captain=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain',$1,'approved') RETURNING id`,[`Cancel-vs-accept captain ${suffix}`]);
    const customerId=customer.rows[0].id,captainId=captain.rows[0].id;
    let tripId=null,canceller,acceptor;
    try{
      await pool.query(`INSERT INTO mobility_captain_presence(captain_id,is_online,latitude,longitude,last_seen_at) VALUES($1,true,30.0445,31.2358,now())`,[captainId]);
      const trip=await pool.query(`INSERT INTO mobility_trips(customer_id,pickup,destination) VALUES($1,'{"latitude":30.0444,"longitude":31.2357}'::jsonb,'{}'::jsonb) RETURNING id`,[customerId]);
      tripId=trip.rows[0].id;
      const dispatched=await pool.query(`SELECT (dispatch_mobility_trip($1)).captain_id AS captain_id`,[tripId]);
      assert.equal(dispatched.rows[0].captain_id,captainId);
      canceller=await pool.connect();acceptor=await pool.connect();
      await canceller.query('BEGIN');
      await canceller.query('SELECT id FROM mobility_trips WHERE id=$1 FOR UPDATE',[tripId]);
      await acceptor.query('BEGIN');
      const accepting=acceptor.query(`SELECT (accept_mobility_trip($1,$2)).state`,[tripId,captainId]).then(()=>null,error=>error);
      await new Promise(resolve=>setTimeout(resolve,75));
      await canceller.query(`UPDATE mobility_trips SET state='cancelled',cancelled_by=$2,cancellation_reason='integration race cancellation',cancelled_at=now(),updated_at=now() WHERE id=$1 AND customer_id=$2 AND state IN ('requested','offered','accepted','arriving')`,[tripId,customerId]);
      await canceller.query(`UPDATE mobility_trip_offers SET status='declined',responded_at=now() WHERE trip_id=$1 AND status IN ('offered','accepted')`,[tripId]);
      await canceller.query('COMMIT');canceller.release();canceller=null;
      const error=await accepting;
      assert.ok(error,'acceptance must fail once customer cancellation commits');
      assert.equal(error.message,'trip_unavailable');
      await acceptor.query('ROLLBACK');acceptor.release();acceptor=null;
      const final=await pool.query(`SELECT t.state,t.captain_id,o.status FROM mobility_trips t JOIN mobility_trip_offers o ON o.trip_id=t.id WHERE t.id=$1`,[tripId]);
      assert.equal(final.rows[0].state,'cancelled');
      assert.equal(final.rows[0].captain_id,null);
      assert.equal(final.rows[0].status,'declined');
    }finally{
      if(canceller){await canceller.query('ROLLBACK').catch(()=>{});canceller.release();}
      if(acceptor){await acceptor.query('ROLLBACK').catch(()=>{});acceptor.release();}
      await pool.query(`UPDATE mobility_captain_presence SET is_online=false,updated_at=now() WHERE captain_id=$1`,[captainId]);
      await pool.query(`UPDATE actors SET state='suspended' WHERE id=ANY($1::uuid[])`,[[customerId,captainId]]);
    }
  });
  await t.test('duplicate customer cancellation commits exactly once and clears pickup credentials',async()=>{
    const suffix=crypto.randomUUID();
    const customer=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer',$1,'active') RETURNING id`,[`Duplicate-cancel customer ${suffix}`]);
    const captain=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain',$1,'approved') RETURNING id`,[`Duplicate-cancel captain ${suffix}`]);
    const customerId=customer.rows[0].id,captainId=captain.rows[0].id;
    let tripId=null,first,second;
    try{
      const trip=await pool.query(`INSERT INTO mobility_trips(customer_id,captain_id,pickup,destination,state,accepted_at,captain_lat,captain_lng,captain_location_at,pickup_code_hash,pickup_code_ciphertext,pickup_code_iv,pickup_code_tag,pickup_code_expires_at) VALUES($1,$2,'{}'::jsonb,'{}'::jsonb,'accepted',now(),30.0445,31.2358,now(),'test-hash','dGVzdA==','dGVzdGl2','dGVzdGFn',now()+interval '30 minutes') RETURNING id`,[customerId,captainId]);
      tripId=trip.rows[0].id;
      await pool.query(`INSERT INTO mobility_trip_offers(trip_id,captain_id,distance_meters,status,expires_at,responded_at) VALUES($1,$2,10,'accepted',now()+interval '30 seconds',now())`,[tripId,captainId]);
      first=await pool.connect();second=await pool.connect();
      await first.query('BEGIN');
      await first.query('SELECT id FROM mobility_trips WHERE id=$1 FOR UPDATE',[tripId]);
      await second.query('BEGIN');
      const duplicate=second.query(`UPDATE mobility_trips SET state='cancelled',cancelled_by=$2,cancellation_reason='duplicate cancellation race',cancelled_at=now(),captain_lat=NULL,captain_lng=NULL,captain_location_at=NULL,pickup_code_hash=NULL,pickup_code_ciphertext=NULL,pickup_code_iv=NULL,pickup_code_tag=NULL,pickup_code_expires_at=NULL,updated_at=now() WHERE id=$1 AND customer_id=$2 AND state IN ('requested','offered','accepted','arriving') RETURNING id`,[tripId,customerId]);
      await new Promise(resolve=>setTimeout(resolve,75));
      const cancelled=await first.query(`UPDATE mobility_trips SET state='cancelled',cancelled_by=$2,cancellation_reason='first cancellation wins',cancelled_at=now(),captain_lat=NULL,captain_lng=NULL,captain_location_at=NULL,pickup_code_hash=NULL,pickup_code_ciphertext=NULL,pickup_code_iv=NULL,pickup_code_tag=NULL,pickup_code_expires_at=NULL,updated_at=now() WHERE id=$1 AND customer_id=$2 AND state IN ('requested','offered','accepted','arriving') RETURNING id`,[tripId,customerId]);
      assert.equal(cancelled.rowCount,1);
      await first.query(`UPDATE mobility_trip_offers SET status='declined',responded_at=now() WHERE trip_id=$1 AND status IN ('offered','accepted')`,[tripId]);
      await first.query(`INSERT INTO service_events(service_code,record_id,actor_id,event_type,payload) VALUES('mobility',$1,$2,'trip.cancelled',$3)`,[tripId,customerId,JSON.stringify({reason:'first cancellation wins',reassigned:false})]);
      await first.query('COMMIT');first.release();first=null;
      const duplicateResult=await duplicate;
      assert.equal(duplicateResult.rowCount,0,'the second cancellation must not mutate an already-cancelled trip');
      await second.query('COMMIT');second.release();second=null;
      const final=await pool.query(`SELECT t.state,t.captain_id,t.captain_lat,t.captain_lng,t.captain_location_at,t.pickup_code_hash,t.pickup_code_ciphertext,t.pickup_code_iv,t.pickup_code_tag,t.pickup_code_expires_at,o.status,(SELECT count(*) FROM service_events e WHERE e.service_code='mobility' AND e.record_id=t.id AND e.event_type='trip.cancelled') AS cancellation_events FROM mobility_trips t JOIN mobility_trip_offers o ON o.trip_id=t.id WHERE t.id=$1`,[tripId]);
      assert.equal(final.rows[0].state,'cancelled');
      assert.equal(final.rows[0].captain_id,captainId,'historical captain assignment remains available for audit');
      assert.equal(final.rows[0].captain_lat,null,'customer cancellation clears live captain latitude');
      assert.equal(final.rows[0].captain_lng,null,'customer cancellation clears live captain longitude');
      assert.equal(final.rows[0].captain_location_at,null,'customer cancellation clears live location timestamp');
      for(const field of ['pickup_code_hash','pickup_code_ciphertext','pickup_code_iv','pickup_code_tag','pickup_code_expires_at'])assert.equal(final.rows[0][field],null,`cancellation clears ${field}`);
      assert.equal(final.rows[0].status,'declined');
      assert.equal(Number(final.rows[0].cancellation_events),1,'only the winning cancellation emits an event');
    }finally{
      if(first){await first.query('ROLLBACK').catch(()=>{});first.release();}
      if(second){await second.query('ROLLBACK').catch(()=>{});second.release();}
      if(tripId){await pool.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now() WHERE trip_id=$1 AND status IN ('offered','accepted')`,[tripId]);await pool.query(`UPDATE mobility_trips SET state='cancelled',updated_at=now() WHERE id=$1`,[tripId]);}
      await pool.query(`UPDATE actors SET state='suspended' WHERE id=ANY($1::uuid[])`,[[customerId,captainId]]);
    }
  });
  await t.test('expired captain offers are closed and dispatched to the next eligible captain',async()=>{
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const customer=await client.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer','Offer expiry customer','active') RETURNING id`);
      const first=await client.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain','Offer expiry first captain','approved') RETURNING id`);
      const second=await client.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain','Offer expiry second captain','approved') RETURNING id`);
      await client.query(`INSERT INTO mobility_captain_presence(captain_id,is_online,latitude,longitude,last_seen_at) VALUES($1,true,30.0445,31.2358,now()),($2,true,30.0500,31.2400,now())`,[first.rows[0].id,second.rows[0].id]);
      const trip=await client.query(`INSERT INTO mobility_trips(customer_id,pickup,destination) VALUES($1,'{"latitude":30.0444,"longitude":31.2357}'::jsonb,'{}'::jsonb) RETURNING id`,[customer.rows[0].id]);
      const initial=await client.query(`SELECT (dispatch_mobility_trip($1)).captain_id captain_id`,[trip.rows[0].id]);
      assert.equal(initial.rows[0].captain_id,first.rows[0].id);
      await client.query(`UPDATE mobility_trip_offers SET offered_at=now()-interval '2 seconds',expires_at=now()-interval '1 second' WHERE trip_id=$1 AND captain_id=$2 AND status='offered'`,[trip.rows[0].id,first.rows[0].id]);
      await client.query('SELECT dispatch_expired_mobility_offers()');
      const offers=await client.query(`SELECT captain_id,status,expires_at FROM mobility_trip_offers WHERE trip_id=$1 ORDER BY offered_at`,[trip.rows[0].id]);
      assert.equal(offers.rowCount,2);
      assert.equal(offers.rows[0].status,'expired');
      assert.equal(offers.rows[1].captain_id,second.rows[0].id);
      assert.equal(offers.rows[1].status,'offered');
      assert.ok(new Date(offers.rows[1].expires_at)>new Date());
    }finally{await client.query('ROLLBACK');client.release();}
  });
  await t.test('HTTP registration, login, and immediate suspension enforcement',async t=>{
    const probe=net.createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
    const secret='integration-test-secret-012345678901234567890123456789';let routeAvailable=true;const routeStub=http.createServer((req,res)=>{if(!routeAvailable){res.writeHead(503,{'content-type':'application/json'});res.end(JSON.stringify({code:'Unavailable'}));return;}res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({code:'Ok',routes:[{distance:12000,duration:900}]}));});await new Promise(resolve=>routeStub.listen(0,'127.0.0.1',resolve));const routePort=routeStub.address().port;const child=spawn(process.execPath,[path.join(__dirname,'../src/server.js')],{env:{...process.env,DATABASE_URL:url,JWT_SECRET:secret,PGSSLMODE:'disable',PORT:String(port),OSRM_BASE_URL:`http://127.0.0.1:${routePort}`},stdio:['ignore','ignore','pipe']});let apiStderr='';child.stderr.setEncoding('utf8');child.stderr.on('data',chunk=>{apiStderr+=chunk;});
    const base=`http://127.0.0.1:${port}`;let ready=false;try{for(let i=0;i<60;i++){if(child.exitCode!==null)throw new Error('API process exited before ready');try{const r=await fetch(base+'/health');if(r.ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,200));}assert.ok(ready,'API did not become ready');
const live=await fetch(base+'/health/live');assert.equal(live.status,200);assert.equal((await live.json()).status,'alive');const readyCheck=await fetch(base+'/health/ready');assert.equal(readyCheck.status,200);const home=await fetch(base+'/');assert.equal(home.status,200);assert.match(home.headers.get('content-security-policy')||'',/frame-ancestors https:\/\/elmagdeg\.com https:\/\/www\.elmagdeg\.com/);assert.ok(home.headers.get('x-request-id'));for(const route of ['/admin','/portal','/track']){const page=await fetch(base+route);assert.equal(page.status,200,`static route ${route}`);assert.match(page.headers.get('content-type')||'',/text\/html/)}
      // The API's independent five-second sweeper must reassign expired offers
      // even when no captain/customer endpoint is polled.
      {
        const suffix=crypto.randomUUID();
        const customer=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer',$1,'active') RETURNING id`,[`Scheduled-sweep customer ${suffix}`]);
        const captains=await pool.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain',$1,'approved'),('captain',$2,'approved') RETURNING id`,[`Scheduled-sweep first ${suffix}`,`Scheduled-sweep second ${suffix}`]);
        const customerId=customer.rows[0].id,firstId=captains.rows[0].id,secondId=captains.rows[1].id;
        let tripId=null;
        try{
          await pool.query(`INSERT INTO mobility_captain_presence(captain_id,is_online,latitude,longitude,last_seen_at) VALUES($1,true,30.0445,31.2358,now()),($2,true,30.0500,31.2400,now())`,[firstId,secondId]);
          const trip=await pool.query(`INSERT INTO mobility_trips(customer_id,pickup,destination) VALUES($1,'{"latitude":30.0444,"longitude":31.2357}'::jsonb,'{}'::jsonb) RETURNING id`,[customerId]);
          tripId=trip.rows[0].id;
          const initial=await pool.query(`SELECT (dispatch_mobility_trip($1)).captain_id AS captain_id`,[tripId]);
          assert.equal(initial.rows[0].captain_id,firstId);
          await pool.query(`UPDATE mobility_trip_offers SET offered_at=now()-interval '2 seconds',expires_at=now()-interval '1 second' WHERE trip_id=$1 AND captain_id=$2 AND status='offered'`,[tripId,firstId]);
          let reassigned=null;
          for(let attempt=0;attempt<12;attempt++){
            await new Promise(resolve=>setTimeout(resolve,500));
            reassigned=await pool.query(`SELECT o.captain_id,o.status,t.state FROM mobility_trip_offers o JOIN mobility_trips t ON t.id=o.trip_id WHERE o.trip_id=$1 AND o.status='offered' AND o.expires_at>now()`,[tripId]);
            if(reassigned.rowCount)break;
          }
          assert.equal(reassigned?.rowCount,1,'scheduled sweep should create a fresh offer without an API request');
          assert.equal(reassigned.rows[0].captain_id,secondId);
          assert.equal(reassigned.rows[0].status,'offered');
          assert.equal(reassigned.rows[0].state,'offered');
          const old=await pool.query(`SELECT status FROM mobility_trip_offers WHERE trip_id=$1 AND captain_id=$2`,[tripId,firstId]);
          assert.equal(old.rows[0].status,'expired');
        }finally{
          const cleanup=await pool.connect();
          try{
            await cleanup.query('BEGIN');
            if(tripId)await cleanup.query(`UPDATE mobility_trips SET state='cancelled',updated_at=now() WHERE id=$1 AND state IN ('requested','offered')`,[tripId]);
            if(tripId)await cleanup.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now() WHERE trip_id=$1 AND status='offered'`,[tripId]);
            await cleanup.query(`UPDATE mobility_captain_presence SET is_online=false,updated_at=now() WHERE captain_id=ANY($1::uuid[])`,[[firstId,secondId]]);
            await cleanup.query(`UPDATE actors SET state='suspended' WHERE id=ANY($1::uuid[])`,[[customerId,firstId,secondId]]);
            await cleanup.query('COMMIT');
            if(tripId){const cleaned=await pool.query(`SELECT t.state,(SELECT count(*)::int FROM mobility_trip_offers o WHERE o.trip_id=t.id AND o.status='offered' AND o.expires_at>now()) AS live_offers FROM mobility_trips t WHERE t.id=$1`,[tripId]);assert.equal(cleaned.rows[0]?.state,'cancelled','scheduled-sweep fixture trip must be cancelled during cleanup');assert.equal(cleaned.rows[0]?.live_offers,0,'scheduled-sweep fixture must not leave a live offer');}
          }catch(error){await cleanup.query('ROLLBACK');throw error;}finally{cleanup.release();}
        }
      }
      const email=`r37-${crypto.randomUUID()}@example.test`,password='Integration-Passphrase-2026!';const reg=await fetch(base+'/v1/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({display_name:'R37 Integration Customer',email,password})});assert.equal(reg.status,201);const created=await reg.json();
      const login=await fetch(base+'/v1/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identity:email,password})});assert.equal(login.status,200);const session=await login.json();
      const me=await fetch(base+'/v1/me',{headers:{authorization:`Bearer ${session.token}`}});assert.equal(me.status,200);
const oldToken=session.token;const changedPassword=await fetch(base+'/v1/auth/change-password',{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${oldToken}`},body:JSON.stringify({current_password:password,new_password:'Integration-New-Passphrase-2026!'})});assert.equal(changedPassword.status,200);session.token=(await changedPassword.json()).token;const oldSession=await fetch(base+'/v1/me',{headers:{authorization:`Bearer ${oldToken}`}});assert.equal(oldSession.status,401);const newSession=await fetch(base+'/v1/me',{headers:{authorization:`Bearer ${session.token}`}});assert.equal(newSession.status,200);
      const request=async(path,method='GET',token=null,data=null,extra={})=>fetch(base+path,{method,headers:{...(data?{'content-type':'application/json'}:{}),...(token?{authorization:`Bearer ${token}`} :{}),...extra},...(data?{body:JSON.stringify(data)}:{})});
      const adminEmail=`r66-admin-${crypto.randomUUID()}@example.test`,adminPassword='Integration-Admin-Passphrase-2026!';const adminHash=await hashPassword(adminPassword);await pool.query(`INSERT INTO actors(kind,display_name,email,state,password_hash) VALUES('admin','R66 Integration Admin',$1,'approved',$2)`,[adminEmail,adminHash]);
      const adminLogin=await fetch(base+'/v1/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identity:adminEmail,password:adminPassword})});assert.equal(adminLogin.status,200);const adminSession=await adminLogin.json();
      const accountBefore=await pool.query(`SELECT token_version FROM actors WHERE id=$1`,[created.actor.id]);const customerTokenBefore=accountBefore.rows[0].token_version;
      const suspendAccount=await fetch(base+`/v1/admin/actors/${created.actor.id}/state`,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${adminSession.token}`},body:JSON.stringify({state:'suspended'})});assert.equal(suspendAccount.status,200,`admin suspend failed: ${await suspendAccount.clone().text()} ${apiStderr}`);const suspendedVersion=await pool.query(`SELECT token_version FROM actors WHERE id=$1`,[created.actor.id]);assert.equal(suspendedVersion.rows[0].token_version,customerTokenBefore+1);
      const suspendedOldToken=await fetch(base+'/v1/me',{headers:{authorization:`Bearer ${session.token}`}});assert.equal(suspendedOldToken.status,401);assert.equal((await suspendedOldToken.json()).error,'invalid_session');
      const reactivateAccount=await fetch(base+`/v1/admin/actors/${created.actor.id}/state`,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${adminSession.token}`},body:JSON.stringify({state:'active'})});assert.equal(reactivateAccount.status,200);const reactivatedOldToken=await fetch(base+'/v1/me',{headers:{authorization:`Bearer ${session.token}`}});assert.equal(reactivatedOldToken.status,401,'reactivation must not revive a token issued before suspension');
      const freshCustomerLogin=await fetch(base+'/v1/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identity:email,password:'Integration-New-Passphrase-2026!'})});assert.equal(freshCustomerLogin.status,200);const freshCustomerSession=await freshCustomerLogin.json();const freshCustomerMe=await fetch(base+'/v1/me',{headers:{authorization:`Bearer ${freshCustomerSession.token}`}});assert.equal(freshCustomerMe.status,200);session.token=freshCustomerSession.token;
const fareSettings=await request('/v1/admin/mobility/pricing','POST',adminSession.token,{base_fare:20,per_km:5,per_minute:0.5,minimum_fare:30});assert.equal(fareSettings.status,200);const commissionSetting=await request('/v1/admin/commission-settings','POST',adminSession.token,{service_code:'mobility',rate_percent:5});assert.equal(commissionSetting.status,201);
      const applyPartner=async(kind,label)=>{const email=`r66-${kind}-${crypto.randomUUID()}@example.test`,password='Integration-Partner-Passphrase-2026!',profile=kind==='captain'?{vehicle_type:'sedan',vehicle_model:'Integration Model',vehicle_year:'2022',vehicle_plate:'TEST-123',service_area:'Cairo'}:{};const r=await request('/v1/partners/applications','POST',null,{kind,display_name:`R66 ${label}`,email,password,profile});const responseBody=await r.clone().json().catch(()=>({}));assert.equal(r.status,201,`${kind} partner application failed: ${JSON.stringify(responseBody)}`);const d=await r.json();const approve=await request(`/v1/admin/actors/${d.application.id}/approve`,'POST',adminSession.token,{});if(kind==='captain'){assert.equal(approve.status,409);assert.equal((await approve.json()).error,'captain_document_verification_not_available');return null;}assert.equal(approve.status,200);const login=await request('/v1/auth/login','POST',null,{identity:email,password});assert.equal(login.status,200);return {actor:d.application,session:await login.json()};};
      const captainApplication=await applyPartner('captain','Captain');assert.equal(captainApplication,null);const captainEmail=`r66-approved-captain-${crypto.randomUUID()}@example.test`,captainPassword='Integration-Captain-Passphrase-2026!',captainHash=await hashPassword(captainPassword),captainProfile={vehicle_type:'sedan',vehicle_model:'Integration Model',vehicle_year:'2022',vehicle_plate:'TEST-123',service_area:'Cairo'};const captainActor=await pool.query(`INSERT INTO actors(kind,display_name,email,state,password_hash) VALUES('captain','R66 Approved Integration Captain',$1,'approved',$2) RETURNING id,kind,display_name`,[captainEmail,captainHash]);await pool.query(`INSERT INTO actor_profiles(actor_id,profile) VALUES($1,$2)`,[captainActor.rows[0].id,JSON.stringify(captainProfile)]);const captainLogin=await request('/v1/auth/login','POST',null,{identity:captainEmail,password:captainPassword});assert.equal(captainLogin.status,200);const captain={actor:captainActor.rows[0],session:await captainLogin.json()};{const availability=await request('/v1/captain/availability','POST',captain.session.token,{online:true,latitude:30.0445,longitude:31.2358});assert.equal(availability.status,200);const availabilityRead=await request('/v1/captain/availability','GET',captain.session.token);assert.equal(availabilityRead.status,200);assert.equal((await availabilityRead.json()).availability.online,true,'a fresh online captain must be shown as available after login');await pool.query(`UPDATE mobility_captain_presence SET last_seen_at=now()-interval '2 minutes' WHERE captain_id=$1`,[captain.actor.id]);const staleAvailability=await request('/v1/captain/availability','GET',captain.session.token);assert.equal((await staleAvailability.json()).availability.online,false,'stale presence must not be restored as online');const renewedAvailability=await request('/v1/captain/availability','POST',captain.session.token,{online:true,latitude:30.0445,longitude:31.2358});assert.equal(renewedAvailability.status,200);
        // R131 integration: a fresh heartbeat must not wake the dispatcher,
        // while a stale-to-online transition must wake it and create an offer.
        const heartbeatTripInsert=await pool.query(`INSERT INTO mobility_trips(customer_id,pickup,destination) VALUES($1,'{"label":"R131 heartbeat pickup","latitude":30.0444,"longitude":31.2357}'::jsonb,'{"label":"R131 heartbeat destination","latitude":30.05,"longitude":31.24}'::jsonb) RETURNING id`,[created.actor.id]);
        const heartbeatTripId=heartbeatTripInsert.rows[0].id;
        const freshHeartbeat=await request('/v1/captain/availability','POST',captain.session.token,{online:true,latitude:30.0446,longitude:31.2359});
        assert.equal(freshHeartbeat.status,200);
        const freshHeartbeatTrip=await pool.query(`SELECT state,captain_id FROM mobility_trips WHERE id=$1`,[heartbeatTripId]);
        assert.equal(freshHeartbeatTrip.rows[0].state,'requested','fresh heartbeat must not dispatch pending trips');
        assert.equal(freshHeartbeatTrip.rows[0].captain_id,null,'fresh heartbeat must not assign a pending trip');
        const freshHeartbeatOffers=await pool.query(`SELECT count(*)::int AS count FROM mobility_trip_offers WHERE trip_id=$1`,[heartbeatTripId]);
        assert.equal(freshHeartbeatOffers.rows[0].count,0,'fresh heartbeat must not create trip offers');
        await pool.query(`UPDATE mobility_captain_presence SET last_seen_at=now()-interval '2 minutes' WHERE captain_id=$1`,[captain.actor.id]);
        const reconnectHeartbeat=await request('/v1/captain/availability','POST',captain.session.token,{online:true,latitude:30.0446,longitude:31.2359});
        assert.equal(reconnectHeartbeat.status,200);
        const reconnectedTrip=await pool.query(`SELECT state,captain_id FROM mobility_trips WHERE id=$1`,[heartbeatTripId]);
        assert.equal(reconnectedTrip.rows[0].state,'offered','stale-to-online transition must wake dispatch for the pending trip');
        assert.equal(reconnectedTrip.rows[0].captain_id,null,'dispatch offers a trip before acceptance');
        const reconnectedOffer=await pool.query(`SELECT status FROM mobility_trip_offers WHERE trip_id=$1 AND captain_id=$2`,[heartbeatTripId,captain.actor.id]);
        assert.equal(reconnectedOffer.rows[0]?.status,'offered','reconnect must create a captain offer');
        await pool.query(`UPDATE mobility_trip_offers SET status='expired',responded_at=now() WHERE trip_id=$1 AND captain_id=$2 AND status='offered'`,[heartbeatTripId,captain.actor.id]);
        await pool.query(`UPDATE mobility_trips SET state='cancelled',cancelled_at=now(),updated_at=now() WHERE id=$1 AND state='offered'`,[heartbeatTripId]);
        const estimate=await request('/v1/mobility/estimate?pickup_latitude=30.0444&pickup_longitude=31.2357&destination_latitude=30.05&destination_longitude=31.24','GET',session.token);pickup_latitude=30.0444&pickup_longitude=31.2357&destination_latitude=30.05&destination_longitude=31.24','GET',session.token);assert.equal(estimate.status,200);assert.equal((await estimate.json()).quote.fare_amount,87.5);const tripKey=`r128-trip-${crypto.randomUUID()}`,tripPayload={pickup:{label:'R61 Pickup',latitude:30.0444,longitude:31.2357},destination:{label:'R61 Destination',latitude:30.05,longitude:31.24}};const tripRes=await request('/v1/mobility/trips','POST',session.token,tripPayload,{'Idempotency-Key':tripKey});assert.equal(tripRes.status,201);const trip=(await tripRes.json()).trip;routeAvailable=false;let tripReplay;try{tripReplay=await request('/v1/mobility/trips','POST',session.token,tripPayload,{'Idempotency-Key':tripKey});}finally{routeAvailable=true;}assert.equal(tripReplay.status,201,'a completed idempotent replay must succeed while routing is unavailable');assert.equal((await tripReplay.json()).trip.id,trip.id,'a replay must return the original trip without creating another trip');const dispatchDiagnostics=await pool.query(`SELECT p.is_online,p.last_seen_at,p.latitude,p.longitude,now() AS database_now,(p.last_seen_at>now()-interval '90 seconds') AS presence_fresh,a.state AS actor_state,(SELECT count(*)::int FROM mobility_trip_offers o WHERE o.captain_id=p.captain_id AND o.status='offered' AND o.expires_at>now()) AS pending_offers,(SELECT count(*)::int FROM mobility_trips t WHERE t.captain_id=p.captain_id AND t.state IN ('accepted','arriving','in_progress')) AS active_trips,(SELECT count(*)::int FROM mobility_trip_offers o WHERE o.trip_id=$2 AND o.captain_id=p.captain_id) AS same_trip_offer_count FROM mobility_captain_presence p JOIN actors a ON a.id=p.captain_id WHERE p.captain_id=$1`,[captain.actor.id,trip.id]);const dispatchEvents=await pool.query(`SELECT event_type,payload FROM service_events WHERE service_code='mobility' AND record_id=$1 ORDER BY created_at`,[trip.id]);const captainPendingOffers=await pool.query(`SELECT o.trip_id,o.status,o.offered_at,o.expires_at,t.state AS trip_state,t.created_at AS trip_created_at,t.customer_id,customer.display_name AS customer_name FROM mobility_trip_offers o JOIN mobility_trips t ON t.id=o.trip_id JOIN actors customer ON customer.id=t.customer_id WHERE o.captain_id=$1 AND o.status='offered' AND o.expires_at>now() ORDER BY o.offered_at`,[captain.actor.id]);const pendingRequestedTrips=await pool.query(`SELECT id,state,created_at,customer_id FROM mobility_trips WHERE captain_id IS NULL AND state='requested' ORDER BY created_at LIMIT 10`);assert.equal(trip.state,'offered',`dispatch diagnostic: ${JSON.stringify({presence:dispatchDiagnostics.rows[0]||null,events:dispatchEvents.rows,captainPendingOffers:captainPendingOffers.rows,pendingRequestedTrips:pendingRequestedTrips.rows})}`);const customerCannotAdvance=await request(`/v1/mobility/trips/${trip.id}/status`,'POST',session.token,{state:'arriving'});assert.equal(customerCannotAdvance.status,400);assert.equal((await customerCannotAdvance.json()).error,'invalid_state_for_role');assert.equal(Number(trip.fare_amount),87.5);assert.equal(trip.distance_meters,12000);assert.equal(trip.duration_seconds,900);const available=await request('/v1/mobility/trips/available','GET',captain.session.token);assert.equal(available.status,200);assert.ok((await available.json()).trips.some(x=>x.id===trip.id));const liveOffer=await pool.query(`SELECT status,expires_at FROM mobility_trip_offers WHERE trip_id=$1 AND captain_id=$2`,[trip.id,captain.actor.id]);assert.equal(liveOffer.rows[0].status,'offered');assert.ok(new Date(liveOffer.rows[0].expires_at)>new Date());const acceptedTrip=await request(`/v1/mobility/trips/${trip.id}/accept`,'POST',captain.session.token,{});assert.equal(acceptedTrip.status,200);const customerCannotComplete=await request(`/v1/mobility/trips/${trip.id}/status`,'POST',session.token,{state:'completed'});assert.equal(customerCannotComplete.status,400);assert.equal((await customerCannotComplete.json()).error,'invalid_state_for_role');const captainCannotSkipTripStart=await request(`/v1/mobility/trips/${trip.id}/status`,'POST',captain.session.token,{state:'completed'});assert.equal(captainCannotSkipTripStart.status,409);assert.equal((await captainCannotSkipTripStart.json()).error,'trip_transition_not_allowed');const incident=await request(`/v1/mobility/trips/${trip.id}/incidents`,'POST',session.token,{category:'emergency',description:'بلاغ اختبار تكامل للطوارئ'});assert.equal(incident.status,201);const incidentData=(await incident.json()).incident;const incidentQueue=await request('/v1/admin/mobility/incidents','GET',adminSession.token);assert.equal(incidentQueue.status,200);assert.ok((await incidentQueue.json()).incidents.some(x=>x.id===incidentData.id));const incidentAck=await request(`/v1/admin/mobility/incidents/${incidentData.id}/state`,'POST',adminSession.token,{state:'acknowledged'});assert.equal(incidentAck.status,200);const incidentResolved=await request(`/v1/admin/mobility/incidents/${incidentData.id}/state`,'POST',adminSession.token,{state:'resolved'});assert.equal(incidentResolved.status,200);const nullLocation=await request(`/v1/mobility/trips/${trip.id}/location`,'POST',captain.session.token,{latitude:null,longitude:null});assert.equal(nullLocation.status,400);assert.equal((await nullLocation.json()).error,'invalid_coordinates');const stringLocation=await request(`/v1/mobility/trips/${trip.id}/location`,'POST',captain.session.token,{latitude:'30.0444',longitude:'31.2357'});assert.equal(stringLocation.status,400);assert.equal((await stringLocation.json()).error,'invalid_coordinates');const locationUpdate=await request(`/v1/mobility/trips/${trip.id}/location`,'POST',captain.session.token,{latitude:30.0444,longitude:31.2357});assert.equal(locationUpdate.status,200);const firstLocation=(await locationUpdate.json()).location;await pool.query('SELECT pg_sleep(0.02)');const resumedLocationUpdate=await request(`/v1/mobility/trips/${trip.id}/location`,'POST',captain.session.token,{latitude:30.0451,longitude:31.2362});assert.equal(resumedLocationUpdate.status,200);const locationRead=await request(`/v1/mobility/trips/${trip.id}/location`,'GET',session.token);assert.equal(locationRead.status,200);const liveLocation=(await locationRead.json()).location;assert.equal(Number(liveLocation.latitude),30.0451);assert.equal(Number(liveLocation.longitude),31.2362);assert.ok(new Date(liveLocation.updated_at)>new Date(firstLocation.updated_at),'a resumed location update must replace the older snapshot');const arriving=await request(`/v1/mobility/trips/${trip.id}/status`,'POST',captain.session.token,{state:'arriving'});assert.equal(arriving.status,200);const pickupCode=await request(`/v1/mobility/trips/${trip.id}/pickup-code`,'GET',session.token);assert.equal(pickupCode.status,200);const code=(await pickupCode.json()).code;assert.match(code,/^\d{6}$/);const captainCannotReadCode=await request(`/v1/mobility/trips/${trip.id}/pickup-code`,'GET',captain.session.token);assert.equal(captainCannotReadCode.status,403);const bypassStart=await request(`/v1/mobility/trips/${trip.id}/status`,'POST',captain.session.token,{state:'in_progress'});assert.equal(bypassStart.status,409);const expiredCodeFixture=await pool.query(`UPDATE mobility_trips SET pickup_code_expires_at=now()-interval '1 second' WHERE id=$1 AND pickup_code_hash IS NOT NULL RETURNING id`,[trip.id]);assert.equal(expiredCodeFixture.rowCount,1,'pickup code expiry fixture must exist');const expiredCodeAttempt=await request(`/v1/mobility/trips/${trip.id}/start`,'POST',captain.session.token,{code});assert.equal(expiredCodeAttempt.status,409);assert.equal((await expiredCodeAttempt.json()).error,'pickup_code_expired');await pool.query(`UPDATE mobility_trips SET pickup_code_expires_at=now()+interval '5 minutes' WHERE id=$1`,[trip.id]);const wrongCode=await request(`/v1/mobility/trips/${trip.id}/start`,'POST',captain.session.token,{code:'000000'});if(code!=='000000')assert.equal(wrongCode.status,403);const started=await request(`/v1/mobility/trips/${trip.id}/start`,'POST',captain.session.token,{code});assert.equal(started.status,200);const replayedPickupCode=await request(`/v1/mobility/trips/${trip.id}/start`,'POST',captain.session.token,{code});assert.equal(replayedPickupCode.status,409,'a pickup code must not be reusable after a successful trip start');const customerCannotCancelInProgress=await request(`/v1/mobility/trips/${trip.id}/status`,'POST',session.token,{state:'cancelled',reason:'محاولة إلغاء بعد بدء الرحلة'});assert.equal(customerCannotCancelInProgress.status,409);const captainCannotCancelInProgress=await request(`/v1/mobility/trips/${trip.id}/status`,'POST',captain.session.token,{state:'cancelled',reason:'محاولة إلغاء بعد بدء الرحلة'});assert.equal(captainCannotCancelInProgress.status,409);const completed=await request(`/v1/mobility/trips/${trip.id}/status`,'POST',captain.session.token,{state:'completed'});assert.equal(completed.status,200);const cashReceipt=await request(`/v1/mobility/trips/${trip.id}/cash-received`,'POST',captain.session.token,{});assert.equal(cashReceipt.status,200);assert.equal((await cashReceipt.json()).trip.payment_state,'paid');const duplicateCashReceipt=await request(`/v1/mobility/trips/${trip.id}/cash-received`,'POST',captain.session.token,{});assert.equal(duplicateCashReceipt.status,409);const commission=await pool.query(`SELECT gross_amount,commission_amount,provider_net_amount FROM commission_ledger WHERE service_code='mobility' AND source_record_id=$1`,[trip.id]);assert.equal(commission.rowCount,1);assert.equal(Number(commission.rows[0].gross_amount),87.5);assert.equal(Number(commission.rows[0].commission_amount),4.38);assert.equal(Number(commission.rows[0].provider_net_amount),83.12);const customerRating=await request(`/v1/mobility/trips/${trip.id}/rating`,'POST',session.token,{score:5,comment:'رحلة ممتازة'});assert.equal(customerRating.status,201);const captainRating=await request(`/v1/mobility/trips/${trip.id}/rating`,'POST',captain.session.token,{score:4,comment:'التزام جيد'});assert.equal(captainRating.status,201);const duplicateRating=await request(`/v1/mobility/trips/${trip.id}/rating`,'POST',session.token,{score:5,comment:'تقييم مكرر'});assert.equal(duplicateRating.status,409);const ratings=await request(`/v1/mobility/trips/${trip.id}/rating`,'GET',session.token);assert.equal(ratings.status,200);assert.equal((await ratings.json()).ratings.length,2);const endedLocation=await request(`/v1/mobility/trips/${trip.id}/location`,'GET',session.token);assert.equal(endedLocation.status,404);const endedLocationWrite=await request(`/v1/mobility/trips/${trip.id}/location`,'POST',captain.session.token,{latitude:30.0452,longitude:31.2363});assert.equal(endedLocationWrite.status,409);assert.equal((await endedLocationWrite.json()).error,'location_update_not_allowed');const secondTripRes=await request('/v1/mobility/trips','POST',session.token,{pickup:{label:'Second pickup',latitude:30.0444,longitude:31.2357},destination:{label:'Second destination',latitude:30.05,longitude:31.24}},{'Idempotency-Key':`r96-trip-${crypto.randomUUID()}`});assert.equal(secondTripRes.status,201);const secondTrip=(await secondTripRes.json()).trip;const secondAccept=await request(`/v1/mobility/trips/${secondTrip.id}/accept`,'POST',captain.session.token,{});assert.equal(secondAccept.status,200);const secondTripLocation=await request(`/v1/mobility/trips/${secondTrip.id}/location`,'POST',captain.session.token,{latitude:30.0555,longitude:31.2555});assert.equal(secondTripLocation.status,200);const captainCancel=await request(`/v1/mobility/trips/${secondTrip.id}/status`,'POST',captain.session.token,{state:'cancelled',reason:'تعذر إكمال الطلب'});assert.equal(captainCancel.status,200);const captainCancelData=await captainCancel.json();assert.equal(captainCancelData.reassigned,true);assert.equal(captainCancelData.trip.state,'requested');const reassignedLocation=await pool.query(`SELECT captain_lat,captain_lng,captain_location_at FROM mobility_trips WHERE id=$1`,[secondTrip.id]);assert.equal(reassignedLocation.rows[0].captain_lat,null,'old captain latitude must be cleared on reassignment');assert.equal(reassignedLocation.rows[0].captain_lng,null,'old captain longitude must be cleared on reassignment');assert.equal(reassignedLocation.rows[0].captain_location_at,null,'old captain location timestamp must be cleared on reassignment');const customerCancel=await request(`/v1/mobility/trips/${secondTrip.id}/status`,'POST',session.token,{state:'cancelled',reason:'إلغاء طلب الاختبار'});assert.equal(customerCancel.status,200);const cleared=await pool.query(`SELECT captain_lat,captain_lng,captain_location_at FROM mobility_trips WHERE id=$1`,[secondTrip.id]);assert.equal(cleared.rows[0].captain_lat,null);assert.equal(cleared.rows[0].captain_lng,null);assert.equal(cleared.rows[0].captain_location_at,null);
        const customerCancelTripRes=await request('/v1/mobility/trips','POST',session.token,{pickup:{label:'Customer cancellation pickup',latitude:30.0444,longitude:31.2357},destination:{label:'Customer cancellation destination',latitude:30.05,longitude:31.24}},{'Idempotency-Key':`r96-customer-cancel-${crypto.randomUUID()}`});assert.equal(customerCancelTripRes.status,201);const customerCancelTrip=(await customerCancelTripRes.json()).trip;const customerCancelAccept=await request(`/v1/mobility/trips/${customerCancelTrip.id}/accept`,'POST',captain.session.token,{});assert.equal(customerCancelAccept.status,200);const customerCancelLocation=await request(`/v1/mobility/trips/${customerCancelTrip.id}/location`,'POST',captain.session.token,{latitude:30.0566,longitude:31.2666});assert.equal(customerCancelLocation.status,200);const customerCancelActive=await request(`/v1/mobility/trips/${customerCancelTrip.id}/status`,'POST',session.token,{state:'cancelled',reason:'اختبار إلغاء العميل'});assert.equal(customerCancelActive.status,200);const customerCancelCleared=await pool.query(`SELECT state,captain_lat,captain_lng,captain_location_at FROM mobility_trips WHERE id=$1`,[customerCancelTrip.id]);assert.equal(customerCancelCleared.rows[0].state,'cancelled');assert.equal(customerCancelCleared.rows[0].captain_lat,null);assert.equal(customerCancelCleared.rows[0].captain_lng,null);assert.equal(customerCancelCleared.rows[0].captain_location_at,null);
        const adminActiveTripRes=await request('/v1/mobility/trips','POST',session.token,{pickup:{label:'Admin active-trip pickup',latitude:30.0444,longitude:31.2357},destination:{label:'Admin active-trip destination',latitude:30.05,longitude:31.24}},{'Idempotency-Key':`r119-admin-active-${crypto.randomUUID()}`});assert.equal(adminActiveTripRes.status,201);const adminActiveTrip=(await adminActiveTripRes.json()).trip;const adminActiveAccept=await request(`/v1/mobility/trips/${adminActiveTrip.id}/accept`,'POST',captain.session.token,{});assert.equal(adminActiveAccept.status,200);
        const blockedCaptainSuspend=await request(`/v1/admin/actors/${captain.actor.id}/state`,'POST',adminSession.token,{state:'suspended'});assert.equal(blockedCaptainSuspend.status,409);assert.equal((await blockedCaptainSuspend.json()).error,'captain_has_active_trip');const stillApproved=await pool.query('SELECT state FROM actors WHERE id=$1',[captain.actor.id]);assert.equal(stillApproved.rows[0].state,'approved');
        const closeAdminActiveTrip=await request(`/v1/mobility/trips/${adminActiveTrip.id}/status`,'POST',session.token,{state:'cancelled',reason:'إغلاق رحلة الاختبار قبل إيقاف الكابتن'});assert.equal(closeAdminActiveTrip.status,200);const restoreCaptainPresence=await request('/v1/captain/availability','POST',captain.session.token,{online:true,latitude:30.0445,longitude:31.2358});assert.equal(restoreCaptainPresence.status,200);
        const adminOfferTripRes=await request('/v1/mobility/trips','POST',session.token,{pickup:{label:'Admin offer pickup',latitude:30.0444,longitude:31.2357},destination:{label:'Admin offer destination',latitude:30.05,longitude:31.24}},{'Idempotency-Key':`r119-admin-offer-${crypto.randomUUID()}`});assert.equal(adminOfferTripRes.status,201);const adminOfferTrip=(await adminOfferTripRes.json()).trip;assert.equal(adminOfferTrip.state,'offered');const pendingAdminOffer=await pool.query(`SELECT status FROM mobility_trip_offers WHERE trip_id=$1 AND captain_id=$2`,[adminOfferTrip.id,captain.actor.id]);assert.equal(pendingAdminOffer.rows[0].status,'offered');
        const suspendedCaptain=await request(`/v1/admin/actors/${captain.actor.id}/state`,'POST',adminSession.token,{state:'suspended'});assert.equal(suspendedCaptain.status,200);assert.equal((await suspendedCaptain.json()).actor.state,'suspended');
        const bypassCaptainReapproval=await request(`/v1/admin/actors/${captain.actor.id}/state`,'POST',adminSession.token,{state:'approved'});assert.equal(bypassCaptainReapproval.status,409);assert.equal((await bypassCaptainReapproval.json()).error,'captain_reapproval_requires_document_verification');const captainStillSuspended=await pool.query('SELECT state FROM actors WHERE id=$1',[captain.actor.id]);assert.equal(captainStillSuspended.rows[0].state,'suspended');
        const invalidatedCaptainSession=await request('/v1/me','GET',captain.session.token);assert.equal(invalidatedCaptainSession.status,401);assert.equal((await invalidatedCaptainSession.json()).error,'invalid_session');
        const captainPresenceAfterSuspend=await pool.query('SELECT is_online,latitude,longitude FROM mobility_captain_presence WHERE captain_id=$1',[captain.actor.id]);assert.equal(captainPresenceAfterSuspend.rows[0].is_online,false);assert.equal(captainPresenceAfterSuspend.rows[0].latitude,null);assert.equal(captainPresenceAfterSuspend.rows[0].longitude,null);
        const releasedAdminOffer=await pool.query('SELECT status FROM mobility_trip_offers WHERE trip_id=$1 AND captain_id=$2',[adminOfferTrip.id,captain.actor.id]);assert.equal(releasedAdminOffer.rows[0].status,'expired');const redispatchedAdminTrip=await pool.query('SELECT state,captain_id FROM mobility_trips WHERE id=$1',[adminOfferTrip.id]);assert.equal(redispatchedAdminTrip.rows[0].state,'requested');assert.equal(redispatchedAdminTrip.rows[0].captain_id,null);

      }
      const projectRes=await fetch(base+'/v1/engineering/projects',{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${session.token}`},body:JSON.stringify({service_group:'engineering',category:'hvac',title:'R46 integration project',description:'Project workflow integration test'})});assert.equal(projectRes.status,201);const project=(await projectRes.json()).project;
      const adminHeaders={'content-type':'application/json',authorization:`Bearer ${adminSession.token}`};
      const merchant=await applyPartner('merchant','Merchant');const storeRes=await request('/v1/marketplace/stores','POST',merchant.session.token,{name:'R53 Test Store',category:'general'});assert.equal(storeRes.status,201);const store=(await storeRes.json()).store;const approveStore=await request(`/v1/admin/marketplace/stores/${store.id}/approve`,'POST',adminSession.token,{});assert.equal(approveStore.status,200);
      const productRes=await request('/v1/marketplace/products','POST',merchant.session.token,{store_id:store.id,name:'R53 Product',category:'test',price:12.50,stock:5});assert.equal(productRes.status,201);const product=(await productRes.json()).product;
      const orderKey=`r53-order-${crypto.randomUUID()}`,orderPayload={store_id:store.id,items:[{product_id:product.id,quantity:2}],subtotal:0,delivery_fee:0};const orderRes=await request('/v1/marketplace/orders','POST',session.token,orderPayload,{'Idempotency-Key':orderKey});assert.equal(orderRes.status,201);const order=(await orderRes.json()).order;assert.equal(Number(order.total_amount),25);
      const duplicateOrder=await request('/v1/marketplace/orders','POST',session.token,orderPayload,{'Idempotency-Key':orderKey});assert.equal(duplicateOrder.status,201);assert.equal((await duplicateOrder.json()).order.id,order.id);
      let stock=await pool.query(`SELECT stock FROM marketplace_products WHERE id=$1`,[product.id]);assert.equal(stock.rows[0].stock,3);
      const cancel=await request(`/v1/marketplace/orders/${order.id}/cancel`,'POST',session.token,{});assert.equal(cancel.status,200);stock=await pool.query(`SELECT stock FROM marketplace_products WHERE id=$1`,[product.id]);assert.equal(stock.rows[0].stock,5);const cancelAgain=await request(`/v1/marketplace/orders/${order.id}/cancel`,'POST',session.token,{});assert.equal(cancelAgain.status,409);
      const merchantCancelKey=`r127-merchant-cancel-${crypto.randomUUID()}`;const merchantOrderRes=await request('/v1/marketplace/orders','POST',session.token,orderPayload,{'Idempotency-Key':merchantCancelKey});assert.equal(merchantOrderRes.status,201);const merchantOrder=(await merchantOrderRes.json()).order;stock=await pool.query(`SELECT stock FROM marketplace_products WHERE id=$1`,[product.id]);assert.equal(stock.rows[0].stock,3);const merchantCancel=await request(`/v1/marketplace/orders/${merchantOrder.id}/status`,'POST',merchant.session.token,{state:'cancelled'});assert.equal(merchantCancel.status,200);assert.equal(merchantCancel.status===200,(await merchantCancel.json()).order.state==='cancelled');stock=await pool.query(`SELECT stock FROM marketplace_products WHERE id=$1`,[product.id]);assert.equal(stock.rows[0].stock,5);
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
      const allowed=await enforceRateLimit({pool,req,res,json},expiryScope,1,2000);
      return {allowed,status:statuses[0]?.status};
    };
    assert.equal((await invokeExpiry()).allowed,true);
    assert.equal((await invokeExpiry()).status,429);
    await new Promise(resolve=>setTimeout(resolve,2100));
    assert.equal((await invokeExpiry()).allowed,true);
  });
  await t.test('pickup-code and cash-receipt fields enforce complete atomic bundles',async()=>{
    const c=await pool.connect();
    try{
      await c.query('BEGIN');
      const suffix=crypto.randomUUID();
      const customer=await c.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer',$1,'active') RETURNING id`,[`Lifecycle bundle customer ${suffix}`]);
      const captain=await c.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain',$1,'approved') RETURNING id`,[`Lifecycle bundle captain ${suffix}`]);
      const trip=await c.query(`INSERT INTO mobility_trips(customer_id,captain_id,pickup,destination,fare_amount,state) VALUES($1,$2,'{}'::jsonb,'{}'::jsonb,125,'completed') RETURNING id`,[customer.rows[0].id,captain.rows[0].id]);
      const tripId=trip.rows[0].id,captainId=captain.rows[0].id;
      await c.query('SAVEPOINT reject_partial_pickup_code');
      await assert.rejects(()=>c.query(`UPDATE mobility_trips SET pickup_code_hash='hash-only' WHERE id=$1`,[tripId]),/mobility_pickup_code_bundle_check/);
      await c.query('ROLLBACK TO SAVEPOINT reject_partial_pickup_code');
      await c.query(`UPDATE mobility_trips SET pickup_code_hash='hash',pickup_code_ciphertext='ciphertext',pickup_code_iv='iv',pickup_code_tag='tag',pickup_code_expires_at=now()+interval '5 minutes' WHERE id=$1`,[tripId]);
      const code=await c.query(`SELECT pickup_code_hash,pickup_code_ciphertext,pickup_code_iv,pickup_code_tag,pickup_code_expires_at FROM mobility_trips WHERE id=$1`,[tripId]);
      for(const field of ['pickup_code_hash','pickup_code_ciphertext','pickup_code_iv','pickup_code_tag','pickup_code_expires_at'])assert.ok(code.rows[0][field],`complete pickup-code bundle includes ${field}`);
      await c.query(`UPDATE mobility_trips SET pickup_code_hash=NULL,pickup_code_ciphertext=NULL,pickup_code_iv=NULL,pickup_code_tag=NULL,pickup_code_expires_at=NULL WHERE id=$1`,[tripId]);
      await c.query('SAVEPOINT reject_partial_cash_receipt');
      await assert.rejects(()=>c.query(`UPDATE mobility_trips SET payment_state='paid' WHERE id=$1`,[tripId]),/mobility_cash_receipt_bundle_check/);
      await c.query('ROLLBACK TO SAVEPOINT reject_partial_cash_receipt');
      await assert.rejects(()=>c.query(`SELECT accrue_service_commission('mobility',$1)`,[tripId]),/source_record_not_completed/);
      await c.query(`UPDATE mobility_trips SET payment_state='paid',cash_received_at=now(),cash_received_by=$2 WHERE id=$1`,[tripId,captainId]);
      const receipt=await c.query(`SELECT payment_state,cash_received_at,cash_received_by FROM mobility_trips WHERE id=$1`,[tripId]);
      assert.equal(receipt.rows[0].payment_state,'paid');
      assert.ok(receipt.rows[0].cash_received_at);
      assert.equal(receipt.rows[0].cash_received_by,captainId);
    }finally{await c.query('ROLLBACK');c.release();}
  });
  await t.test('commission accrual is idempotent and ledger immutable',async()=>{
    const c=await pool.connect();try{await c.query('BEGIN');
      const customer=await c.query(`INSERT INTO actors(kind,display_name,state) VALUES('customer','Commission customer','active') RETURNING id`);
      const captain=await c.query(`INSERT INTO actors(kind,display_name,state) VALUES('captain','Commission captain','approved') RETURNING id`);
      const trip=await c.query(`INSERT INTO mobility_trips(customer_id,captain_id,pickup,destination,fare_amount,state) VALUES($1,$2,'{}'::jsonb,'{}'::jsonb,100,'completed') RETURNING id`,[customer.rows[0].id,captain.rows[0].id]);
      await c.query(`UPDATE service_commission_settings SET effective_until=now() WHERE service_code='mobility' AND effective_until IS NULL`);await c.query(`UPDATE mobility_trips SET payment_state='paid',cash_received_at=now(),cash_received_by=$2 WHERE id=$1`,[trip.rows[0].id,captain.rows[0].id]);await c.query(`INSERT INTO service_commission_settings(service_code,rate_percent) VALUES('mobility',5)`);
      const first=await c.query(`SELECT (accrue_service_commission('mobility',$1)).*`,[trip.rows[0].id]);
      const second=await c.query(`SELECT (accrue_service_commission('mobility',$1)).*`,[trip.rows[0].id]);
      assert.equal(first.rows[0].id,second.rows[0].id);assert.equal(Number(first.rows[0].commission_amount),5);
      await c.query('SAVEPOINT reject_ledger_update');await assert.rejects(()=>c.query(`UPDATE commission_ledger SET settlement_state='settled' WHERE id=$1`,[first.rows[0].id]));await c.query('ROLLBACK TO SAVEPOINT reject_ledger_update');await c.query('SAVEPOINT reject_ledger_truncate');await assert.rejects(()=>c.query('TRUNCATE commission_ledger'));await c.query('ROLLBACK TO SAVEPOINT reject_ledger_truncate');
    }finally{await c.query('ROLLBACK');c.release();}
  });
});
