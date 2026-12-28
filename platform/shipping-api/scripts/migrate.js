'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {Client} = require('pg');

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

async function main() {
  const connectionString = required('DATABASE_URL');
  const confirmHost = required('MIGRATION_CONFIRM_HOST');
  const confirmPort = String(required('MIGRATION_CONFIRM_PORT'));
  const confirmDatabase = required('MIGRATION_CONFIRM_DATABASE');
  const sslMode = process.env.PGSSLMODE || 'verify-full';
  const client = new Client({
    connectionString,
    ssl: sslMode === 'disable' ? false : {rejectUnauthorized: sslMode === 'verify-full'}
  });

  await client.connect();
  try {
    const identity = await client.query(
      'SELECT current_database() AS db, inet_server_addr()::text AS host, inet_server_port()::text AS port'
    );
    const actual = identity.rows[0];
    if (actual.db !== confirmDatabase) throw new Error('Migration target database confirmation mismatch');
    if (actual.port && actual.port !== confirmPort) throw new Error('Migration target port confirmation mismatch');
    if (actual.host && confirmHost !== 'localhost' && actual.host !== confirmHost) {
      throw new Error('Migration target host confirmation mismatch');
    }
    if (!/shipping/i.test(actual.db)) throw new Error('Refusing migration: database name must identify a Shipping database');

    await client.query('SELECT pg_advisory_lock(hashtext($1))', ['elmagd-shipping-migrations']);
    await client.query('CREATE SCHEMA IF NOT EXISTS shipping');
    await client.query(`
      CREATE TABLE IF NOT EXISTS shipping.schema_migrations (
        filename text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const directory = path.join(__dirname, '..', 'db');
    const files = fs.readdirSync(directory).filter(name => /^\d+_[a-z0-9_-]+\.sql$/i.test(name)).sort();
    for (const filename of files) {
      const sql = fs.readFileSync(path.join(directory, filename), 'utf8');
      const crypto = require('node:crypto');
      const checksum = crypto.createHash('sha256').update(sql).digest('hex');
      const previous = await client.query(
        'SELECT checksum FROM shipping.schema_migrations WHERE filename=$1',
        [filename]
      );
      if (previous.rowCount) {
        if (previous.rows[0].checksum !== checksum) {
          throw new Error(`Applied migration checksum changed: ${filename}`);
        }
        continue;
      }
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          'INSERT INTO shipping.schema_migrations(filename,checksum) VALUES($1,$2)',
          [filename,checksum]
        );
        await client.query('COMMIT');
        process.stdout.write(`Applied ${filename}\\n`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(hashtext($1))', ['elmagd-shipping-migrations']).catch(() => {});
    await client.end();
  }
}

main().catch(error => {
  process.stderr.write(`Shipping migration failed: ${error.message}\\n`);
  process.exitCode = 1;
});
