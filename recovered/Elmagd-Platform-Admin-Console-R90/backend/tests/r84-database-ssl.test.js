'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {databaseSslConfig} = require('../src/database-config');

test('database TLS is enabled with certificate validation for require and verify-full', () => {
  for (const mode of ['require', 'verify-full']) {
    assert.deepEqual(databaseSslConfig('postgresql://user:pass@db.example:5432/app', mode), {rejectUnauthorized: true});
  }
});
test('database TLS may be disabled only for loopback development databases', () => {
  assert.equal(databaseSslConfig('postgresql://user:pass@localhost:5432/app', 'disable'), false);
  assert.equal(databaseSslConfig('postgresql://user:pass@127.0.0.1:5432/app', ''), false);
  assert.throws(() => databaseSslConfig('postgresql://user:pass@db.example:5432/app', 'disable'), /loopback/);
});
test('remote database connections fail closed when TLS mode is missing or invalid', () => {
  assert.throws(() => databaseSslConfig('postgresql://user:pass@db.example:5432/app', ''), /requires PGSSLMODE/);
  assert.throws(() => databaseSslConfig('postgresql://user:pass@db.example:5432/app', 'true'), /requires PGSSLMODE/);
});
test('database URL must be a PostgreSQL URL', () => {
  assert.throws(() => databaseSslConfig('not-a-url', 'require'), /valid PostgreSQL URL/);
  assert.throws(() => databaseSslConfig('https://example.com', 'require'), /postgres or postgresql/);
});
