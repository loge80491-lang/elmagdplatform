'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const runner = fs.readFileSync(path.join(__dirname, '../scripts/migrate.js'), 'utf8');
const config = fs.readFileSync(path.join(__dirname, '../src/database-config.js'), 'utf8');

test('migration runner imports and uses the shared API database TLS policy', () => {
  assert.match(runner, /require\(['\"]\.\.\/src\/database-config['\"]\)/);
  assert.match(runner, /databaseSslConfig\(process\.env\.DATABASE_URL, process\.env\.PGSSLMODE\)/);
  assert.match(runner, /ssl,\s*max: 1/);
  assert.doesNotMatch(runner, /isLoopback && sslMode === ['\"]disable['\"]/);
  assert.match(config, /if \(!mode && isLoopback\) return false/);
});

test('migration target identity confirmation remains before loading pg', () => {
  assert.ok(runner.indexOf('MIGRATION_CONFIRM_HOST') < runner.indexOf("require('pg')"));
  assert.ok(runner.indexOf('databaseSslConfig') < runner.indexOf("require('pg')"));
});
