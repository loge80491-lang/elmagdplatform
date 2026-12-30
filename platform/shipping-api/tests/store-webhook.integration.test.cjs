'use strict';

const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const path=require('node:path');
const {Client}=require('pg');

const port=Number(process.env.SHIPPING_STORE_WEBHOOK_TEST_PORT||18766);
const base=`http://127.0.0.1:${port}`;
const keyId='ci-store-key';
const secret='ci-store-webhook-secret-at-least-32-characters';
const carrierId='b7a6c4d2-8e10-4a11-9b22-334455667788';
const child=spawn(process.execPath,[path.join(__dirname,'..','src','server.js')],{
  env:{
    ...process.env,
    PORT:String(port),
    SESSION_TOKEN_PEPPER:'ci-shipping-session-pepper-32-characters-minimum',
    PGSSLMODE:'disable',
    STORE_WEBHOOK_KEYS_JSON:JSON.stringify({[keyId]:secret}),
    STORE_DEFAULT_CARRIER_ID:carrierId
  },
  stdio:['ignore','pipe','pipe']
});
let output='';
child.stdout.on('data',chunk=>output+=chunk.toString());
child.stderr.on('data',chunk=>output+=chunk.toString());

async function waitReady(){
  for(let i=0;i<60;i++){
    if(child.exitCode!==null) throw new Error(`Shipping API exited early: ${output}`);
    try{const response=await fetch(base+'/healthz');if(response.status===200)return;}catch(_){}
    await new Promise(resolve=>setTimeout(resolve,200));
  }
  throw new Error(`Shipping API did not become ready: ${output}`);
}
function eventFor(storeOrderId,overrides={}){
  return {
    event_id:crypto.randomUUID(),
    issuer:'elmagdeg-store',
    event_type:'store.order.ready_for_shipping',
    issued_at:new Date().toISOString(),
    schema_version:1,
    data:{
      store_order_id:storeOrderId,
      store_order_number:'MG-STORE-CI-001',
      sender:{name:'Elmagd Store',phone:'+201000000001'},
      recipient:{name:'CI Customer',phone:'+201000000002'},
      pickup:{label:'Giza warehouse'},
      destination:{label:'Cairo delivery'},
      package_description:'CI store order parcel',
      cod_amount:125,
      ...overrides
    }
  };
}
async function signedRequest(event,{timestamp=Math.floor(Date.now()/1000),signatureOverride=null}={}){
  const raw=JSON.stringify(event);
  const timestampText=String(timestamp);
  const signature=signatureOverride||crypto.createHmac('sha256',secret).update(timestampText+'.').update(raw).digest('hex');
  const response=await fetch(base+'/v1/integrations/store/events',{
    method:'POST',
    headers:{
      'content-type':'application/json',
      'x-elmagd-key-id':keyId,
      'x-elmagd-timestamp':timestampText,
      'x-elmagd-signature':'sha256='+signature
    },
    body:raw
  });
  return {status:response.status,body:await response.json()};
}
async function main(){
  const db=new Client({connectionString:process.env.DATABASE_URL,ssl:false});
  let fixtureCreated=false;
  const eventIds=[];
  const orderId='ci-store-order-'+crypto.randomUUID();
  try{
    await db.connect();
    await waitReady();
    await db.query(
      "INSERT INTO shipping.operators(id,role,display_name,password_hash,status) VALUES($1,'carrier','CI Store Default Carrier','ci-fixture-password-hash','approved')",
      [carrierId]
    );
    fixtureCreated=true;

    const validEvent=eventFor(orderId);
    eventIds.push(validEvent.event_id);
    const unsigned=await fetch(base+'/v1/integrations/store/events',{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(validEvent)
    });
    assert.equal(unsigned.status,401);

    const invalidSignature=await signedRequest(validEvent,{signatureOverride:'0'.repeat(64)});
    assert.equal(invalidSignature.status,401);
    const stale=await signedRequest(validEvent,{timestamp:Math.floor(Date.now()/1000)-301});
    assert.equal(stale.status,401);

    const unsupported=eventFor(orderId+'-cancel');
    unsupported.event_type='store.order.cancelled';
    const unsupportedResponse=await signedRequest(unsupported);
    assert.equal(unsupportedResponse.status,400);

    const created=await signedRequest(validEvent);
    assert.equal(created.status,201);
    assert.equal(created.body.ok,true);
    assert.equal(created.body.syncStatus,'linked');
    assert.ok(created.body.shipment.id);
    assert.match(created.body.shipment.tracking_code,/^MG[A-F0-9]{24}$/);

    const replay=await signedRequest(validEvent);
    assert.equal(replay.status,200);
    assert.equal(replay.body.replayed,true);
    assert.equal(replay.body.shipmentId,created.body.shipment.id);

    const retryWithNewEvent=eventFor(orderId);
    eventIds.push(retryWithNewEvent.event_id);
    const orderReplay=await signedRequest(retryWithNewEvent);
    assert.equal(orderReplay.status,200);
    assert.equal(orderReplay.body.replayed,true);
    assert.equal(orderReplay.body.shipmentId,created.body.shipment.id);

    const sameEventDifferentBody={...validEvent,data:{...validEvent.data,package_description:'Changed body under same event id'}};
    const eventConflict=await signedRequest(sameEventDifferentBody);
    assert.equal(eventConflict.status,409);
    assert.equal(eventConflict.body.error,'store_event_id_conflict');

    const changedOrder=eventFor(orderId,{package_description:'Changed order after shipment linked'});
    eventIds.push(changedOrder.event_id);
    const orderConflict=await signedRequest(changedOrder);
    assert.equal(orderConflict.status,409);
    assert.equal(orderConflict.body.error,'store_order_already_linked_with_different_payload');

    const stored=await db.query(
      'SELECT shipment_id,sync_status FROM shipping.store_order_links WHERE issuer=$1 AND store_order_id=$2',
      ['elmagdeg-store',orderId]
    );
    assert.equal(stored.rowCount,1);
    assert.equal(stored.rows[0].shipment_id,created.body.shipment.id);
    assert.equal(stored.rows[0].sync_status,'linked');
    const shipments=await db.query(
      "SELECT count(*)::int AS count FROM shipping.shipments WHERE customer_issuer='elmagdeg-store' AND customer_subject=$1",
      ['store-order:'+orderId]
    );
    assert.equal(shipments.rows[0].count,1);
    const outbox=await db.query(
      "SELECT count(*)::int AS count FROM shipping.integration_outbox WHERE event_type='shipping.store_order.shipment_created' AND payload->>'storeOrderId'=$1",
      [orderId]
    );
    assert.equal(outbox.rows[0].count,1);
    console.log('Store webhook integration passed: HMAC verification, timestamp window, inbox replay protection, unique order-to-shipment link, transactionally-created shipment/outbox, and conflict handling.');
  }finally{
    if(child.exitCode===null){child.kill('SIGTERM');await new Promise(resolve=>child.once('exit',resolve));}
    if(db._connected){
      await db.query('DELETE FROM shipping.store_order_links WHERE issuer=$1 AND store_order_id=$2',['elmagdeg-store',orderId]).catch(()=>{});
      await db.query("DELETE FROM shipping.integration_outbox WHERE event_type='shipping.store_order.shipment_created' AND payload->>'storeOrderId'=$1",[orderId]).catch(()=>{});
      await db.query("DELETE FROM shipping.shipments WHERE customer_issuer='elmagdeg-store' AND customer_subject=$1",['store-order:'+orderId]).catch(()=>{});
      for(const id of eventIds) await db.query('DELETE FROM shipping.integration_inbox WHERE event_id=$1',[id]).catch(()=>{});
      await db.query("DELETE FROM shipping.rate_limit_counters WHERE scope='store-webhook-key' AND subject_hash=$1",[crypto.createHash('sha256').update(keyId).digest('hex')]).catch(()=>{});
      if(fixtureCreated) await db.query('DELETE FROM shipping.operators WHERE id=$1',[carrierId]).catch(()=>{});
      await db.end();
    }
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
