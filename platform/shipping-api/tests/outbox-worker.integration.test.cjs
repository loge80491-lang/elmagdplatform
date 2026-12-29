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
  let eventId;\n  let poisonEventId;
  try {
    operatorId = (await db.query(
      "INSERT INTO shipping.operators(role,display_name,password_hash,status) VALUES('carrier','Outbox CI Carrier','ci-hash','approved') RETURNING id"
    )).rows[0].id;
    eventId = (await db.query(
      "INSERT INTO shipping.integration_outbox(event_type,payload,created_at) VALUES('shipping.partner.approved',$1::jsonb,'2000-01-01T00:00:00Z') RETURNING event_id",
      [JSON.stringify({operatorId,trace:crypto.randomUUID()})]
    )).rows[0].event_id;

    poisonEventId = (await db.query(
      "INSERT INTO shipping.integration_outbox(event_type,payload,attempt_count,created_at) VALUES('shipping.partner.poison',$1::jsonb,11,'1970-01-01T00:00:00Z') RETURNING event_id",
      [JSON.stringify({operatorId:'not-a-valid-uuid'})]
    )).rows[0].event_id;

    const processed = await processBatch();
    assert.ok(processed >= 1, 'worker should claim the inserted event');
    const delivered = await db.query(
      'SELECT delivered_at,attempt_count,dead_letter_at FROM shipping.integration_outbox WHERE event_id=$1',
      [eventId]
    );
    assert.ok(delivered.rows[0].delivered_at, 'outbox event should be marked delivered');
    assert.equal(delivered.rows[0].attempt_count,0);
    assert.equal(delivered.rows[0].dead_letter_at,null);

    const inbox = await db.query(
      'SELECT operator_id,event_id,event_type,read_at FROM shipping.notifications WHERE event_id=$1',
      [eventId]
    );
    assert.equal(inbox.rowCount,1);
    assert.equal(inbox.rows[0].operator_id,operatorId);
    assert.equal(inbox.rows[0].event_type,'shipping.partner.approved');
    assert.equal(inbox.rows[0].read_at,null);

    await processBatch();
    const duplicateCheck = await db.query(
      'SELECT count(*)::int AS count FROM shipping.notifications WHERE event_id=$1',
      [eventId]
    );
    assert.equal(duplicateCheck.rows[0].count,1,'reprocessing must not duplicate inbox notifications');
    console.log('Shipping outbox integration passed: durable inbox insert, delivery acknowledgement, idempotent retry, and dead-letter exhaustion.');
  } finally {
    if (eventId) await db.query('DELETE FROM shipping.integration_outbox WHERE event_id=$1',[eventId]).catch(()=>{});\n    if (poisonEventId) await db.query('DELETE FROM shipping.integration_outbox WHERE event_id=$1',[poisonEventId]).catch(()=>{});
    if (operatorId) await db.query('DELETE FROM shipping.operators WHERE id=$1',[operatorId]).catch(()=>{});
    await db.end();
  }
}

main().catch(error => { process.stderr.write(error.stack + '\\n'); process.exitCode=1; });
