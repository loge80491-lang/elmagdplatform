'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const script = fs.readFileSync(path.join(__dirname, '../scripts/provision-admin.js'), 'utf8');

test('admin provisioning uses the shared PostgreSQL TLS policy', () => {
  assert.match(script, /require\(['"]\.\.\/src\/database-config['"]\)/);
  assert.match(script, /databaseSslConfig\(process\.env\.DATABASE_URL,process\.env\.PGSSLMODE\)/);
  assert.match(script, /ssl,max:1/);
  assert.doesNotMatch(script, /PGSSLMODE==='require'\?\{rejectUnauthorized:true\}:undefined/);
});

test('admin provisioning validates TLS before loading the PostgreSQL driver', () => {
  assert.ok(script.indexOf('databaseSslConfig') < script.indexOf("require('pg')"));
  assert.ok(script.indexOf('Database connection blocked') < script.indexOf("require('pg')"));
});

test('initial admin provisioning never overwrites or reactivates an existing administrator', () => {
  assert.match(script, /ON CONFLICT\\(kind,email\\) DO NOTHING RETURNING/);
  assert.match(script, /admin_already_exists_no_overwrite/);
  assert.match(script, /ADMIN_DISPLAY_NAME must be 2 to 120 characters/);
  assert.match(script, /ADMIN_EMAIL must be a valid email address/);
  assert.doesNotMatch(script, /ON CONFLICT\\(kind,email\\) DO UPDATE/);
  assert.doesNotMatch(script, /state='approved',password_hash=EXCLUDED/);
  assert.doesNotMatch(script, /token_version=actors\\.token_version\\+1/);
});
