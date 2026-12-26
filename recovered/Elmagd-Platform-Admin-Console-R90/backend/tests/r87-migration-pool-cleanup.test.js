'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const runner = fs.readFileSync(path.join(__dirname, '../scripts/migrate.js'), 'utf8');

test('migration pool has a bounded connection timeout', () => {
  assert.match(runner, /connectionTimeoutMillis:\s*5000/);
});

test('migration runner closes the pool even when acquiring a client fails', () => {
  assert.match(runner, /let client;[\s\S]*?try \{[\s\S]*?client = await pool\.connect\(\);/);
  assert.match(runner, /finally \{[\s\S]*?if \(client\) client\.release\(\);[\s\S]*?await pool\.end\(\);/);
});

test('migration advisory unlock and client release are guarded when no client exists', () => {
  assert.match(runner, /if \(locked && client\)[\s\S]*?if \(client\) client\.release\(\);/);
});
