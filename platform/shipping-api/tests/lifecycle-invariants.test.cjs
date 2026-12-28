'use strict';

const assert = require('node:assert/strict');
const {Client} = require('pg');

async function expectPgFailure(client, sql, params, codes) {
  await client.query('SAVEPOINT expected_failure');
  let caught = null;
  try {
    await client.query(sql, params);
  } catch (error) {
    caught = error;
  }
  await client.query('ROLLBACK TO SAVEPOINT expected_failure');
  await client.query('RELEASE SAVEPOINT expected_failure');
  assert.ok(caught, 'expected PostgreSQL statement to fail');
  assert.ok(codes.includes(caught.code), `unexpected PostgreSQL error code: ${caught.code} / ${caught.message}`);
}

async function main() {
  const url = process.env.SHIPPING_SCHEMA_TEST_DATABASE_URL;
  assert.ok(url, 'SHIPPING_SCHEMA_TEST_DATABASE_URL is required');
  const db = new Client({connectionString:url, ssl:false});
  await db.connect();
  try {
    await db.query('BEGIN');
    const carrier = (await db.query(
      "INSERT INTO shipping.operators(role,display_name,password_hash,status) VALUES('carrier','Carrier Test','hash','approved') RETURNING id"
    )).rows[0].id;
    const courier = (await db.query(
      "INSERT INTO shipping.operators(role,display_name,password_hash,status) VALUES('courier','Courier Test','hash','approved') RETURNING id"
    )).rows[0].id;
    const wrongRole = (await db.query(
      "INSERT INTO shipping.operators(role,display_name,password_hash,status) VALUES('shipping_admin','Admin Test','hash','approved') RETURNING id"
    )).rows[0].id;

    const shipment = (await db.query(`
      INSERT INTO shipping.shipments(
        tracking_code,carrier_id,courier_id,customer_subject,customer_issuer,
        sender,recipient,pickup,destination,package_description
      ) VALUES ('TEST-SHIP-001',$1,$2,'customer-1','test-issuer',
        '{}'::jsonb,'{}'::jsonb,'{}'::jsonb,'{}'::jsonb,'test parcel')
      RETURNING id
    `,[carrier,courier])).rows[0].id;

    await expectPgFailure(db, `
      INSERT INTO shipping.shipments(
        tracking_code,carrier_id,customer_subject,customer_issuer,
        sender,recipient,pickup,destination,package_description
      ) VALUES ('TEST-SHIP-WRONG',$1,'customer-2','test-issuer',
        '{}'::jsonb,'{}'::jsonb,'{}'::jsonb,'{}'::jsonb,'test parcel')
    `,[wrongRole],['23514']);

    await expectPgFailure(db,
      "UPDATE shipping.shipments SET state='delivered' WHERE id=$1",[shipment],['23514']);
    await db.query("UPDATE shipping.shipments SET state='assigned' WHERE id=$1",[shipment]);
    await db.query("UPDATE shipping.shipments SET state='picked_up' WHERE id=$1",[shipment]);
    await db.query("UPDATE shipping.shipments SET state='in_transit' WHERE id=$1",[shipment]);
    await db.query("UPDATE shipping.shipments SET state='delivered' WHERE id=$1",[shipment]);
    const delivered = await db.query('SELECT delivered_at FROM shipping.shipments WHERE id=$1',[shipment]);
    assert.ok(delivered.rows[0].delivered_at, 'delivered_at must be set on delivery');

    const event = (await db.query(
      "INSERT INTO shipping.shipment_events(shipment_id,event_type) VALUES($1,'created') RETURNING id",[shipment]
    )).rows[0].id;
    await expectPgFailure(db,
      "UPDATE shipping.shipment_events SET event_type='rewritten' WHERE id=$1",[event],['55000']);

    await expectPgFailure(db, `
      INSERT INTO shipping.delivery_locations(shipment_id,courier_id,latitude,longitude,location_at,sharing_enabled)
      VALUES ($1,$2,29.9,31.2,now(),true)
    `,[shipment,courier],['23514']);

    const q1=(await db.query(
      "INSERT INTO shipping.quote_requests(customer_subject,customer_issuer,sender,recipient,pickup,destination,package_description) VALUES('c1','issuer','{}','{}','{}','{}','parcel one') RETURNING id"
    )).rows[0].id;
    const q2=(await db.query(
      "INSERT INTO shipping.quote_requests(customer_subject,customer_issuer,sender,recipient,pickup,destination,package_description) VALUES('c2','issuer','{}','{}','{}','{}','parcel two') RETURNING id"
    )).rows[0].id;
    const offer=(await db.query(
      "INSERT INTO shipping.quote_offers(request_id,carrier_id,amount) VALUES($1,$2,100) RETURNING id",[q1,carrier]
    )).rows[0].id;
    await db.query('SAVEPOINT wrong_offer');
    await db.query('UPDATE shipping.quote_requests SET winning_offer_id=$1 WHERE id=$2',[offer,q2]);
    await expectPgFailure(db,'SET CONSTRAINTS shipping.quote_winning_offer_same_request_fk IMMEDIATE',[],['23503']);
    await db.query('ROLLBACK TO SAVEPOINT wrong_offer');

    await db.query('ROLLBACK');
    console.log('Shipping lifecycle invariants passed: role checks, allowed/blocked transitions, immutable events, location consent, and quote ownership.');
  } catch (error) {
    await db.query('ROLLBACK').catch(()=>{});
    throw error;
  } finally {
    await db.end();
  }
}

main().catch(error => { console.error(error); process.exitCode=1; });
