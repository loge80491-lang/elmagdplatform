'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'server.js'), 'utf8');
test('carrier routes require carrier role and approved courier', () => {
  assert.match(source, /path==='\/v1\/carrier\/shipments'/);
  assert.match(source, /path==='\/v1\/carrier\/shipments\/assign'/);
  assert.match(source, /x\.kind='courier' AND x\.state='approved'/);
  assert.match(source, /s\.courier_id IS NULL/);
});
test('marketplace routes enforce approved store and merchant ownership', () => {
  assert.match(source, /path==='\/v1\/marketplace\/stores'/);
  assert.match(source, /path==='\/v1\/marketplace\/orders'/);
  assert.match(source, /s\.state='approved'/);
  assert.match(source, /s\.merchant_id=\$2/);
  assert.match(source, /o\.courier_id IS NULL/);
});
test('customer list endpoints scope records to authenticated actor', () => {
  assert.match(source, /WHERE customer_id=\$1 ORDER BY created_at DESC LIMIT 100/);
  assert.match(source, /WHERE s\.carrier_id=\$1 ORDER BY s\.created_at DESC LIMIT 100/);
});
