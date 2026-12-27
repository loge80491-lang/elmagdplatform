'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {databaseSslConfig} = require('../src/database-config');

const root = path.resolve(__dirname, '..');
const files = [
  'schema.sql',
  '002_atomic_workflows.sql',
  '003_api_foundation.sql',
  '004_operations_and_audit.sql',
  '005_mobility_lifecycle.sql',
  '006_marketplace_catalog.sql',
  '007_mobility_location.sql',
  '008_platform_projects.sql',
  '009_append_only_audit.sql',
  '010_actor_token_version.sql',
  '011_trip_location_retention.sql',
  '012_project_quotes.sql',
  '013_shared_rate_limits.sql',
  '014_mobility_captain_presence.sql',
  '015_mobility_nearest_dispatch.sql',
  '016_mobility_route_fares.sql',
  '017_mobility_pickup_code.sql',
  '018_mobility_cash_ratings.sql',
  '019_mobility_cancellation_incidents.sql',
  '021_mobility_accept_lock_order.sql',
  '022_mobility_accept_requires_online_captain.sql',
  '023_mobility_accept_requires_fresh_presence.sql',
  '024_mobility_accept_serializes_captain_assignments.sql',
  '025_mobility_admin_suspension_guard.sql'
];

// Captain document metadata is deliberately excluded from the default migration
// sequence until private object storage has been provisioned and verified.
if (process.env.ENABLE_CAPTAIN_DOCUMENT_MIGRATION === '1') {
  if (process.env.CAPTAIN_DOCUMENT_STORAGE_READY !== 'YES') {
    console.error('Migration blocked: captain document storage must be provisioned and verified before enabling migration 020.');
    process.exit(1);
  }
  files.splice(files.indexOf('021_mobility_accept_lock_order.sql'), 0, '020_captain_documents.sql');
}

function migrationPlan() {
  return files.map((file, index) => {
    const sql = fs.readFileSync(path.join(root, file), 'utf8');
    return {
      order: index + 1,
      file,
      sha256: crypto.createHash('sha256').update(sql).digest('hex')
    };
  });
}

function printPlan(plan) {
  console.log('Migration plan (read-only; no database connection opened):');
  for (const item of plan) {
    console.log(`${String(item.order).padStart(2, '0')}. ${item.file}  sha256=${item.sha256}`);
  }
  console.log(`Total: ${plan.length} migrations. No changes were made.`);
}

const plan = migrationPlan();
if (process.argv.includes('--plan')) {
  printPlan(plan);
  process.exit(0);
}

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is required. Run "npm run migrate:plan" to inspect the migration sequence without connecting.');
  process.exit(1);
}

// Require an explicit confirmation of both destination host and database name.
// This prevents a copied production DATABASE_URL from being used accidentally.
let target;
try {
  target = new URL(process.env.DATABASE_URL);
} catch {
  console.error('DATABASE_URL must be a valid PostgreSQL URL.');
  process.exit(1);
}
if (!['postgres:', 'postgresql:'].includes(target.protocol)) {
  console.error('DATABASE_URL must use the postgres or postgresql protocol.');
  process.exit(1);
}
const actualHost = target.hostname.toLowerCase();
const actualPort = target.port || '5432';
const actualDatabase = decodeURIComponent(target.pathname.replace(/^\//, ''));
const confirmedHost = (process.env.MIGRATION_CONFIRM_HOST || '').trim().toLowerCase();
const confirmedPort = (process.env.MIGRATION_CONFIRM_PORT || '').trim();
const confirmedDatabase = (process.env.MIGRATION_CONFIRM_DATABASE || '').trim();
if (!confirmedHost || !confirmedPort || !confirmedDatabase || confirmedHost !== actualHost || confirmedPort !== actualPort || confirmedDatabase !== actualDatabase) {
  console.error('Migration blocked: MIGRATION_CONFIRM_HOST, MIGRATION_CONFIRM_PORT, and MIGRATION_CONFIRM_DATABASE must exactly match the DATABASE_URL destination.');
  console.error(`Target identity (non-secret): host=${actualHost || '(empty)'} port=${actualPort || '(empty)'} database=${actualDatabase || '(empty)'}`);
  process.exit(1);
}

// Reuse the API's single TLS policy so local and remote connections cannot drift.
let ssl;
try {
  ssl = databaseSslConfig(process.env.DATABASE_URL, process.env.PGSSLMODE);
} catch (error) {
  console.error(`Migration blocked: ${error.message}`);
  process.exit(1);
}

const { Pool } = require('pg');
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl,
  max: 1,
  connectionTimeoutMillis: 5000
});

(async () => {
  let client;
  let locked = false;
  try {
    client = await pool.connect();
    await client.query('SELECT pg_advisory_lock($1)', [7319462026]);
    locked = true;
    await client.query(`CREATE TABLE IF NOT EXISTS elmagd_schema_migrations(
      file_name text PRIMARY KEY,
      sha256 text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);

    for (const item of plan) {
      const prior = await client.query(
        'SELECT sha256 FROM elmagd_schema_migrations WHERE file_name=$1',
        [item.file]
      );
      if (prior.rowCount) {
        if (prior.rows[0].sha256 !== item.sha256) {
          throw Object.assign(new Error(`Applied migration checksum changed: ${item.file}`), { migration: item.file });
        }
        console.log(`Skipped ${item.file} (already applied)`);
        continue;
      }

      const sql = fs.readFileSync(path.join(root, item.file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          'INSERT INTO elmagd_schema_migrations(file_name,sha256) VALUES($1,$2)',
          [item.file, item.sha256]
        );
        await client.query('COMMIT');
        console.log(`Applied ${item.file}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw Object.assign(error, { migration: item.file });
      }
    }
  } finally {
    if (locked && client) await client.query('SELECT pg_advisory_unlock($1)', [7319462026]).catch(() => {});
    if (client) client.release();
    await pool.end();
  }
})().catch(error => {
  console.error(`Migration failed${error.migration ? ` at ${error.migration}` : ''}: ${error.message}`);
  process.exit(1);
});
