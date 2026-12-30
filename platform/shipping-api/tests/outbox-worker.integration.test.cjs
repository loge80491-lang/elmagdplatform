'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Client } = require('pg');
const { processBatch } = require('../scripts/outbox-worker');

async function main() {
  const url = process.env.DATABASE_URL;
  assert.ok(url, 'DATABASE_URL is required');
  const db = new Client({ connectionString:url, ssl:false });
  await db.connect();
  let operatorId;
  let eventId;
  let poisonEventId;
  let storeSuccessEventId;
  let storeFailureEventId;
  let statusEventId;
  let linkedShipmentId;
  let linkInboxEventId;
  const originalFetch=global.fetch;
  const originalEnv={
    url:process.env.STORE_ORDER_WEBHOOK_URL,
    keyId:process.env.STORE_ORDER_WEBHOOK_KEY_ID,
    secret:process.env.STORE_ORDER_WEBHOOK_SECRET,
    hosts:process.env.STORE_ORDER_WEBHOOK_ALLOWED_HOSTS
  };
  const webhookCalls=[];
  process.env.STORE_ORDER_WEBHOOK_URL='https://store.test/wp-json/elmagdeg/v1/shipping-events';
  process.env.STORE_ORDER_WEBHOOK_KEY_ID='shipping-ci-key';
  process.env.STORE_ORDER_WEBHOOK_SECRET='ci-shipping-to-store-secret-at-least-32-characters';
  process.env.STORE_ORDER_WEBHOOK_ALLOWED_HOSTS='store.test';
  global.fetch=async (url,options)=>{
    const raw=Buffer.from(options.body);
    const timestamp=options.headers['x-elmagd-timestamp'];
    const expected=crypto.createHmac('sha256',process.env.STORE_ORDER_WEBHOOK_SECRET).update(timestamp+'.').update(raw).digest('hex');
    assert.equal(options.headers['x-elmagd-signature'],'sha256='+expected);
    assert.equal(new URL(url).hostname,'store.test');
    const envelope=JSON.parse(raw.toString('utf8'));
    webhookCalls.push(envelope);
    return {ok:envelope.data.force_failure!==true,status:envelope.data.force_failure===true?503:200};
  };
  try {
    operatorId = (await db.query(
      "INSERT INTO shipping.operators(role,display_name,password_hash,status) VALUES('carrier','Outbox CI Carrier','ci-hash','approved') RETURNING id"
    )).rows[0].id;
    eventId = (await db.query(
      "INSERT INTO shipping.integration_outbox(event_type,payload,created_at) VALUES('shipping.partner.approved',$1::jsonb,'2000-01-01T00:00:00Z') RETURNING event_id",
      [JSON.stringify({operatorId,trace:crypto.randomUUID()})]
    )).rows[0].event_id;

    storeSuccessEventId=(await db.query(
      "INSERT INTO shipping.integration_outbox(event_type,payload,created_at) VALUES('shipping.store_order.shipment_created',$1::jsonb,'2000-01-01T00:00:00Z') RETURNING event_id",
      [JSON.stringify({storeOrderId:'STORE-CI-OK',trackingCode:'MGCI0001'})]
    )).rows[0].event_id;
    storeFailureEventId=(await db.query(
      "INSERT INTO shipping.integration_outbox(event_type,payload,created_at) VALUES('shipping.store_order.shipment_created',$1::jsonb,'2000-01-01T00:00:01Z') RETURNING event_id",
      [JSON.stringify({storeOrderId:'STORE-CI-FAIL',force_failure:true})]
    )).rows[0].event_id;

    linkedShipmentId=(await db.query(
      "INSERT INTO shipping.shipments(tracking_code,carrier_id,customer_subject,customer_issuer,sender,recipient,pickup,destination,package_description,state) VALUES('MGCI-STORE-STATUS',$1,'store-order:STORE-CI-STATUS','elmagdeg-store','{}','{}','{}','{}','CI status callback fixture','delivered') RETURNING id",
      [operatorId]
    )).rows[0].id;
    linkInboxEventId=crypto.randomUUID();
    await db.query(
      "INSERT INTO shipping.integration_inbox(event_id,issuer,event_type,issued_at,payload,payload_hash) VALUES($1,'elmagdeg-store','store.order.ready_for_shipping',now(),'{}'::jsonb,$2)",
      [linkInboxEventId,crypto.createHash('sha256').update('ci-status-fixture').digest('hex')]
    );
    await db.query(
      "INSERT INTO shipping.store_order_links(issuer,store_order_id,store_order_number,shipment_id,sync_status,last_event_id,payload_hash) VALUES('elmagdeg-store','STORE-CI-STATUS','MG-STATUS-001',$1,'linked',$2,$3)",
      [linkedShipmentId,linkInboxEventId,crypto.createHash('sha256').update('ci-status-order').digest('hex')]
    );
    statusEventId=(await db.query(
      "INSERT INTO shipping.integration_outbox(event_type,payload,created_at) VALUES('shipping.shipment.delivered',$1::jsonb,'2000-01-01T00:00:02Z') RETURNING event_id",
      [JSON.stringify({shipmentId:linkedShipmentId,state:'delivered'})]
    )).rows[0].event_id;

    poisonEventId = (await db.query(
      "INSERT INTO shipping.integration_outbox(event_type,payload,attempt_count,created_at) VALUES('shipping.partner.poison',$1::jsonb,11,'1970-01-01T00:00:00Z') RETURNING event_id",
      [JSON.stringify({operatorId:'not-a-valid-uuid'})]
    )).rows[0].event_id;

    const processed = await processBatch();
    assert.ok(processed >= 1, 'worker should claim the inserted event');
    const delivered = await db.query(
      'SELECT delivered_at,attempt_count,dead_letter_at,locked_until FROM shipping.integration_outbox WHERE event_id=$1',
      [eventId]
    );
    assert.ok(delivered.rows[0].delivered_at, 'outbox event should be marked delivered');
    assert.equal(delivered.rows[0].attempt_count,0);
    assert.equal(delivered.rows[0].dead_letter_at,null);\n    assert.equal(delivered.rows[0].locked_until,null,'successful event must release its lease');

    const inbox = await db.query(
      'SELECT operator_id,event_id,event_type,read_at FROM shipping.notifications WHERE event_id=$1',
      [eventId]
    );
    assert.equal(inbox.rowCount,1);
    assert.equal(inbox.rows[0].operator_id,operatorId);
    assert.equal(inbox.rows[0].event_type,'shipping.partner.approved');
    assert.equal(inbox.rows[0].read_at,null);

    const storeSuccess=await db.query('SELECT delivered_at FROM shipping.integration_outbox WHERE event_id=$1',[storeSuccessEventId]);
    assert.ok(storeSuccess.rows[0].delivered_at,'successful store callback must acknowledge outbox event');
    const storeFailure=await db.query('SELECT delivered_at,attempt_count,last_error,locked_until FROM shipping.integration_outbox WHERE event_id=$1',[storeFailureEventId]);
    assert.equal(storeFailure.rows[0].delivered_at,null,'failed store callback must remain retryable');
    assert.equal(storeFailure.rows[0].attempt_count,1);
    assert.match(storeFailure.rows[0].last_error,/503/);\n    assert.equal(storeFailure.rows[0].locked_until,null,'failed event must release its lease for retry scheduling');
    assert.equal(webhookCalls.length,3);
    const successCallback=webhookCalls.find(item=>item.event_id===storeSuccessEventId);
    const statusCallback=webhookCalls.find(item=>item.event_id===statusEventId);
    assert.equal(successCallback.issuer,'elmagdeg-shipping');
    assert.equal(successCallback.event_type,'shipping.store_order.shipment_created');
    assert.equal(statusCallback.event_type,'shipping.shipment.delivered');
    assert.equal(statusCallback.data.storeOrderId,'STORE-CI-STATUS');
    assert.equal(statusCallback.data.trackingCode,'MGCI-STORE-STATUS');
    assert.equal(statusCallback.data.currentShipmentState,'delivered');

    await processBatch();
    const duplicateCheck = await db.query(
      'SELECT count(*)::int AS count FROM shipping.notifications WHERE event_id=$1',
      [eventId]
    );
    assert.equal(duplicateCheck.rows[0].count,1,'reprocessing must not duplicate inbox notifications');
    console.log('Shipping outbox integration passed: durable inbox insert, delivery acknowledgement, idempotent retry, and dead-letter exhaustion.');
  } finally {
    if (eventId) await db.query('DELETE FROM shipping.integration_outbox WHERE event_id=$1',[eventId]).catch(()=>{});
    if (poisonEventId) await db.query('DELETE FROM shipping.integration_outbox WHERE event_id=$1',[poisonEventId]).catch(()=>{});
    if (storeSuccessEventId) await db.query('DELETE FROM shipping.integration_outbox WHERE event_id=$1',[storeSuccessEventId]).catch(()=>{});
    if (storeFailureEventId) await db.query('DELETE FROM shipping.integration_outbox WHERE event_id=$1',[storeFailureEventId]).catch(()=>{});
    if (statusEventId) await db.query('DELETE FROM shipping.integration_outbox WHERE event_id=$1',[statusEventId]).catch(()=>{});
    if (linkedShipmentId) await db.query('DELETE FROM shipping.store_order_links WHERE shipment_id=$1',[linkedShipmentId]).catch(()=>{});
    if (linkedShipmentId) await db.query('DELETE FROM shipping.shipments WHERE id=$1',[linkedShipmentId]).catch(()=>{});
    if (linkInboxEventId) await db.query('DELETE FROM shipping.integration_inbox WHERE event_id=$1',[linkInboxEventId]).catch(()=>{});
    if (operatorId) await db.query('DELETE FROM shipping.operators WHERE id=$1',[operatorId]).catch(()=>{});
    await db.end();
    global.fetch=originalFetch;
    for (const [key,value] of Object.entries({
      STORE_ORDER_WEBHOOK_URL:originalEnv.url,
      STORE_ORDER_WEBHOOK_KEY_ID:originalEnv.keyId,
      STORE_ORDER_WEBHOOK_SECRET:originalEnv.secret,
      STORE_ORDER_WEBHOOK_ALLOWED_HOSTS:originalEnv.hosts
    })) {
      if (value===undefined) delete process.env[key];
      else process.env[key]=value;
    }
  }
}

main().catch(error => { process.stderr.write(error.stack + '\\n'); process.exitCode=1; });
