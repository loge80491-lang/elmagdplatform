'use strict';

const assert = require('node:assert/strict');
const {Client} = require('pg');

async function main() {
  const adminUrl = process.env.SHIPPING_SCHEMA_TEST_DATABASE_URL || process.env.TEST_DATABASE_URL;
  const runtimeUrl = process.env.SHIPPING_RUNTIME_TEST_DATABASE_URL;
  assert.ok(adminUrl, 'admin database URL is required');
  assert.ok(runtimeUrl, 'runtime database URL is required');

  const admin = new Client({connectionString:adminUrl, ssl:false});
  const runtime = new Client({connectionString:runtimeUrl, ssl:false});
  await admin.connect();
  try {
    await admin.query("CREATE TABLE IF NOT EXISTS public.isolation_canary (id integer PRIMARY KEY)");
    await admin.query("REVOKE ALL ON SCHEMA public FROM PUBLIC");
    await admin.query("REVOKE ALL ON TABLE public.isolation_canary FROM PUBLIC");
    await admin.query("DO $do$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='shipping_runtime_test') THEN CREATE ROLE shipping_runtime_test LOGIN PASSWORD 'ci-shipping-runtime-only'; END IF; END $do$");
    await admin.query("ALTER ROLE shipping_runtime_test LOGIN PASSWORD 'ci-shipping-runtime-only'");
    await admin.query("REVOKE ALL ON DATABASE " + (await admin.query('SELECT current_database() AS n')).rows[0].n + " FROM shipping_runtime_test");
    await admin.query("GRANT CONNECT ON DATABASE " + (await admin.query('SELECT current_database() AS n')).rows[0].n + " TO shipping_runtime_test");
    await admin.query("REVOKE ALL ON SCHEMA public FROM shipping_runtime_test");
    await admin.query("GRANT USAGE ON SCHEMA shipping TO shipping_runtime_test");
    await admin.query("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA shipping TO shipping_runtime_test");
    await admin.query("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA shipping TO shipping_runtime_test");
    await admin.query("ALTER DEFAULT PRIVILEGES IN SCHEMA shipping GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO shipping_runtime_test");
    await admin.query("ALTER DEFAULT PRIVILEGES IN SCHEMA shipping GRANT USAGE, SELECT ON SEQUENCES TO shipping_runtime_test");
  } finally {
    await admin.end();
  }

  await runtime.connect();
  try {
    const ok = await runtime.query('SELECT count(*)::int AS n FROM shipping.shipments');
    assert.equal(typeof ok.rows[0].n, 'number');
    await assert.rejects(
      runtime.query('SELECT * FROM public.isolation_canary'),
      error => ['42501','3F000'].includes(error.code),
      'shipping runtime must not read public schema objects'
    );
    await assert.rejects(
      runtime.query('CREATE TABLE public.shipping_escape_attempt(id integer)'),
      error => ['42501','3F000'].includes(error.code),
      'shipping runtime must not create objects in public schema'
    );
    console.log('Shipping DB privilege isolation passed: shipping access allowed; public read/create denied.');
  } finally {
    await runtime.end();
  }
}

main().catch(error => { console.error(error); process.exitCode=1; });
