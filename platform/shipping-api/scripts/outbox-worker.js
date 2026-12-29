'use strict';

const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
const MAX_ATTEMPTS = Math.max(1, Number(process.env.OUTBOX_MAX_ATTEMPTS || 12));
const BATCH_SIZE = Math.min(100, Math.max(1, Number(process.env.OUTBOX_BATCH_SIZE || 25)));
const LOCK_SECONDS = 60;

async function recipientsFor(client, event) {
  const p = event.payload || {};
  if (p.shipmentId) {
    const result = await client.query(
      'SELECT carrier_id,courier_id FROM shipping.shipments WHERE id=$1',
      [p.shipmentId]
    );
    if (!result.rowCount) return [];
    return [...new Set([result.rows[0].carrier_id, result.rows[0].courier_id].filter(Boolean))];
  }
  if (p.operatorId) return [p.operatorId];
  if (p.carrierId) return [p.carrierId];
  if (p.requestId && event.event_type === 'shipping.quote_request.created') {
    const result = await client.query(
      "SELECT id FROM shipping.operators WHERE role='carrier' AND status='approved'"
    );
    return result.rows.map(row => row.id);
  }
  return [];
}

async function deliverOne(client, event) {
  const recipients = await recipientsFor(client, event);
  for (const operatorId of recipients) {
    await client.query(
      `INSERT INTO shipping.notifications(operator_id,event_id,event_type,payload)
       VALUES($1,$2,$3,$4::jsonb) ON CONFLICT(operator_id,event_id) DO NOTHING`,
      [operatorId,event.event_id,event.event_type,JSON.stringify(event.payload || {})]
    );
  }
}

async function processBatch() {
  const client = await pool.connect();
  let processed = 0;
  try {
    await client.query('BEGIN');
    const claimed = await client.query(
      `SELECT event_id,event_type,payload,attempt_count
       FROM shipping.integration_outbox
       WHERE delivered_at IS NULL AND dead_letter_at IS NULL
         AND next_attempt_at<=now()
         AND (locked_until IS NULL OR locked_until<now())
       ORDER BY created_at,event_id
       LIMIT $1 FOR UPDATE SKIP LOCKED`,
      [BATCH_SIZE]
    );
    for (const event of claimed.rows) {
      await client.query('SAVEPOINT shipping_outbox_event');
      try {
        await deliverOne(client,event);
        await client.query('RELEASE SAVEPOINT shipping_outbox_event');
        await client.query(
          'UPDATE shipping.integration_outbox SET delivered_at=now(),locked_until=NULL,last_error=\'\' WHERE event_id=$1',
          [event.event_id]
        );
      } catch (error) {
        await client.query('ROLLBACK TO SAVEPOINT shipping_outbox_event');
        await client.query('RELEASE SAVEPOINT shipping_outbox_event');
        const attempts = event.attempt_count + 1;
        const dead = attempts >= MAX_ATTEMPTS;
        const delaySeconds = Math.min(3600, 15 * (2 ** Math.min(attempts - 1, 8)));
        await client.query(
          `UPDATE shipping.integration_outbox
           SET attempt_count=$2,locked_until=NULL,last_error=$3,
               next_attempt_at=now()+($4::text || ' seconds')::interval,
               dead_letter_at=CASE WHEN $5 THEN now() ELSE NULL END
           WHERE event_id=$1`,
          [event.event_id,attempts,String(error.message || error).slice(0,1000),delaySeconds,dead]
        );
      }
      processed++;
    }
    await client.query('COMMIT');
    return processed;
  } catch (error) {
    await client.query('ROLLBACK').catch(()=>{});
    throw error;
  } finally {
    client.release();
  }
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const once = process.argv.includes('--once');
  do {
    const count = await processBatch();
    if (once) break;
    if (!count) await new Promise(resolve => setTimeout(resolve, 2000));
  } while (true);
}

if (require.main === module) {
  main().catch(error => { process.stderr.write(`Shipping outbox worker failed: ${error.message}\\n`); process.exitCode=1; })
    .finally(() => pool.end());
}

module.exports = { processBatch, recipientsFor };
