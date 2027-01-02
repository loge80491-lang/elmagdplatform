'use strict';

const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
const MAX_ATTEMPTS = Math.max(1, Number(process.env.OUTBOX_MAX_ATTEMPTS || 12));
const BATCH_SIZE = Math.min(100, Math.max(1, Number(process.env.OUTBOX_BATCH_SIZE || 25)));
const LOCK_SECONDS = 300;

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

function storeWebhookConfig() {
  const rawUrl=process.env.STORE_ORDER_WEBHOOK_URL;
  const keyId=String(process.env.STORE_ORDER_WEBHOOK_KEY_ID||'');
  const secret=String(process.env.STORE_ORDER_WEBHOOK_SECRET||'');
  const allowedHosts=String(process.env.STORE_ORDER_WEBHOOK_ALLOWED_HOSTS||'')
    .split(',').map(value=>value.trim().toLowerCase()).filter(Boolean);
  if (!rawUrl || !keyId || secret.length<32 || !/^[A-Za-z0-9._-]{1,64}$/.test(keyId)) {
    throw new Error('store_order_webhook_not_configured');
  }
  const target=new URL(rawUrl);
  if (target.protocol!=='https:' || target.username || target.password || target.hash ||
      !allowedHosts.includes(target.hostname.toLowerCase())) {
    throw new Error('store_order_webhook_target_not_allowlisted_https');
  }
  return {target,keyId,secret};
}

async function deliverStoreEvent(event) {
  const {target,keyId,secret}=storeWebhookConfig();
  const timestamp=String(Math.floor(Date.now()/1000));
  const envelope={event_id:event.event_id,issuer:'elmagdeg-shipping',event_type:event.event_type,
    issued_at:new Date().toISOString(),schema_version:1,data:event.payload||{}};
  const raw=Buffer.from(JSON.stringify(envelope),'utf8');
  const signature=require('node:crypto').createHmac('sha256',secret)
    .update(timestamp+'.').update(raw).digest('hex');
  const response=await fetch(target,{method:'POST',redirect:'error',headers:{
    'content-type':'application/json','x-elmagd-key-id':keyId,
    'x-elmagd-timestamp':timestamp,'x-elmagd-signature':'sha256='+signature
  },body:raw,signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw new Error('store_order_webhook_http_'+response.status);
}

async function deliverOne(client, event) {
  if (event.event_type === 'shipping.store_order.shipment_created' ||
      event.event_type.startsWith('shipping.store_order.status.')) {
    await deliverStoreEvent(event);
    return;
  }
  if (event.event_type.startsWith('shipping.shipment.') && event.payload && event.payload.shipmentId) {
    const linked=await client.query(
      `SELECT l.store_order_id,l.store_order_number,s.tracking_code,s.state
       FROM shipping.store_order_links l
       JOIN shipping.shipments s ON s.id=l.shipment_id
       WHERE l.shipment_id=$1 AND l.sync_status='linked'`,
      [event.payload.shipmentId]
    );
    if (linked.rowCount) {
      const order=linked.rows[0];
      await deliverStoreEvent({
        ...event,
        payload:{
          ...event.payload,
          storeOrderId:order.store_order_id,
          storeOrderNumber:order.store_order_number,
          trackingCode:order.tracking_code,
          currentShipmentState:event.payload.state || event.event_type.slice('shipping.shipment.'.length)
        }
      });
      return;
    }
  }
  const recipients = await recipientsFor(client, event);
  for (const operatorId of recipients) {
    await client.query(
      `INSERT INTO shipping.notifications(operator_id,event_id,event_type,payload)
       VALUES($1,$2,$3,$4::jsonb) ON CONFLICT(operator_id,event_id) DO NOTHING`,
      [operatorId,event.event_id,event.event_type,JSON.stringify(event.payload || {})]
    );
  }
}

async function recordFailure(client,event,error) {
  const attempts = Number(event.attempt_count || 0) + 1;
  const dead = attempts >= MAX_ATTEMPTS;
  const delaySeconds = Math.min(3600, 15 * (2 ** Math.min(attempts - 1, 8)));
  await client.query(
    `UPDATE shipping.integration_outbox
     SET attempt_count=$2,locked_until=NULL,last_error=$3,
         next_attempt_at=now()+($4::text || ' seconds')::interval,
         dead_letter_at=CASE WHEN $5 THEN now() ELSE NULL END
     WHERE event_id=$1 AND delivered_at IS NULL`,
    [event.event_id,attempts,String(error.message || error).slice(0,1000),delaySeconds,dead]
  );
}

async function processBatch() {
  const client = await pool.connect();
  let claimed = [];
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `WITH candidates AS (
         SELECT event_id
         FROM shipping.integration_outbox
         WHERE delivered_at IS NULL AND dead_letter_at IS NULL
           AND next_attempt_at<=now()
           AND (locked_until IS NULL OR locked_until<now())
         ORDER BY created_at,event_id
         LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       UPDATE shipping.integration_outbox AS o
       SET locked_until=now()+($2::text || ' seconds')::interval
       FROM candidates
       WHERE o.event_id=candidates.event_id
       RETURNING o.event_id,o.event_type,o.payload,o.attempt_count`,
      [BATCH_SIZE,LOCK_SECONDS]
    );
    claimed = result.rows;
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(()=>{});
    throw error;
  } finally {
    client.release();
  }

  let processed = 0;
  for (const event of claimed) {
    const eventClient = await pool.connect();
    try {
      await deliverOne(eventClient,event);
      await eventClient.query(
        `UPDATE shipping.integration_outbox
         SET delivered_at=now(),locked_until=NULL,last_error=''
         WHERE event_id=$1 AND delivered_at IS NULL`,
        [event.event_id]
      );
    } catch (error) {
      await recordFailure(eventClient,event,error);
    } finally {
      eventClient.release();
    }
    processed++;
  }
  return processed;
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

module.exports = { processBatch, recipientsFor, storeWebhookConfig, deliverStoreEvent, close: () => pool.end() };
