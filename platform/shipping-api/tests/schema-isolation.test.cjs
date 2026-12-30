'use strict';
const assert = require('node:assert/strict');
const {Pool} = require('pg');

async function main() {
  const url = process.env.SHIPPING_SCHEMA_TEST_DATABASE_URL || process.env.TEST_DATABASE_URL;
  assert.ok(url, 'SHIPPING_SCHEMA_TEST_DATABASE_URL or TEST_DATABASE_URL is required');
  const pool = new Pool({connectionString:url, ssl:false, max:1});
  try {
    const tables = await pool.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema='shipping' AND table_type='BASE TABLE'
      ORDER BY table_name
    `);
    const names = tables.rows.map(row => row.table_name);
    const required = [
      'operators','operator_sessions','partner_documents','partner_review_events','shipments','shipment_events',
      'quote_requests','quote_offers','dispatch_profiles','delivery_locations',
      'disputes','dispute_events','idempotency_records','rate_limit_counters',
      'integration_inbox','integration_outbox','notifications','store_order_links'
    ];
    for (const name of required) assert.ok(names.includes(name), `missing shipping table: ${name}`);

    const foreignKeys = await pool.query(`
      SELECT tc.table_schema, tc.table_name, ccu.table_schema AS foreign_schema,
             ccu.table_name AS foreign_table
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON tc.constraint_name=kcu.constraint_name
       AND tc.constraint_schema=kcu.constraint_schema
      JOIN information_schema.constraint_column_usage ccu
        ON ccu.constraint_name=tc.constraint_name
       AND ccu.constraint_schema=tc.constraint_schema
      WHERE tc.constraint_type='FOREIGN KEY'
        AND tc.table_schema='shipping'
    `);
    const external = foreignKeys.rows.filter(row => row.foreign_schema !== 'shipping');
    assert.deepEqual(external, [], 'shipping foreign keys must never target another schema');

    const forbidden = await pool.query(`
      SELECT table_schema, table_name FROM information_schema.tables
      WHERE table_schema='shipping'
        AND table_name ~ '(mobility|marketplace|merchant|project|trip)'
    `);
    assert.deepEqual(forbidden.rows, [], 'cross-product tables must not be created in shipping schema');

    console.log(`Shipping schema isolation checks passed: ${required.length} required tables; ${foreignKeys.rowCount} internal foreign keys; zero cross-schema foreign keys.`);
  } finally {
    await pool.end();
  }
}
main().catch(error => { console.error(error); process.exitCode=1; });
