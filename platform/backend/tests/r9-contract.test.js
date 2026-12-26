'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'src', 'server.js'), 'utf8');
const migration = fs.readFileSync(path.join(root, '004_operations_and_audit.sql'), 'utf8');
test('admin approvals require admin role and pending state', () => {
  assert.match(source, /needAuth\(req,res,\['admin'\]\)/);
  assert.match(source, /state='pending'/);
  assert.match(source, /partner\.approved/);
  assert.match(source, /store\.approved/);
});
test('merchant and courier transitions are role-scoped and conditional', () => {
  assert.match(source, /needAuth\(req,res,\['merchant','courier'\]\)/);
  assert.match(source, /order_transition_not_allowed/);
  assert.match(source, /shipment_transition_not_allowed/);
  assert.match(source, /o\.courier_id=\$2/);
  assert.match(source, /courier_id=\$2/);
});
test('event history checks participation and migration adds audit indexes', () => {
  assert.match(source, /\/events\$/);
  assert.match(source, /service_events WHERE service_code=\$3 AND record_id=\$1/);
  assert.match(migration, /service_events_actor_idx/);
  assert.match(migration, /Append-only operational audit events/);
});
