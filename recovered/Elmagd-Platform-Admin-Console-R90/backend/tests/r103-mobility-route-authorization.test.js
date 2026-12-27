'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'server.js'), 'utf8');

test('pickup-code retrieval is limited to the authenticated customer who owns the trip', () => {
  const route = source.match(/if\(method==='GET'&&pickupCode\)\{([\s\S]*?)\n/);
  assert.ok(route, 'pickup-code GET route must exist');
  assert.match(route[1], /needAuth\(req,res,\['customer'\]\)/);
  assert.match(route[1], /customer_id=\$2/);
  assert.match(route[1], /state IN \('accepted','arriving'\)/);
});

test('trip start is limited to the assigned captain and arriving state', () => {
  const route = source.match(/if\(method==='POST'&&tripStart\)\{([\s\S]*?)\n/);
  assert.ok(route, 'trip-start POST route must exist');
  assert.match(route[1], /needAuth\(req,res,\['captain'\]\)/);
  assert.match(route[1], /captain_id=\$2 AND state='arriving'/);
  assert.match(route[1], /pickup_code_hash=NULL/);
});

test('arriving and completion transitions require the assigned captain and exact predecessor state', () => {
  const route = source.match(/if\(method==='POST' && tripStatus\)\{([\s\S]*?)\n  const accept=/);
  assert.ok(route, 'trip status route must exist');
  assert.match(route[1], /needAuth\(req,res,\['customer','captain'\]\)/);
  assert.match(route[1], /captain_id=\$2/);
  assert.match(route[1], /state='accepted' AND \$3='arriving'/);
  assert.match(route[1], /state='in_progress' AND \$3='completed'/);
  assert.match(route[1], /invalid_state_for_role/);
});

test('cash receipt is restricted to the assigned captain on a completed unpaid cash trip', () => {
  const route = source.match(/if\(method==='POST'&&cashReceived\)\{([\s\S]*?)\n/);
  assert.ok(route, 'cash-received POST route must exist');
  assert.match(route[1], /needAuth\(req,res,\['captain'\]\)/);
  assert.match(route[1], /captain_id=\$2 AND state='completed' AND payment_method='cash' AND payment_state='pending'/);
  assert.match(route[1], /FOR UPDATE/);
});

test('rating is restricted to a trip participant after completion and derives the other participant', () => {
  const route = source.match(/if\(method==='POST'&&tripRating\)\{([\s\S]*?)\n  if\(method==='GET'&&tripRating\)/);
  assert.ok(route, 'trip-rating POST route must exist');
  assert.match(route[1], /customer_id=\$2 OR captain_id=\$2/);
  assert.match(route[1], /state!=='completed'/);
  assert.match(route[1], /const target=trip\.rows\[0\]\.customer_id===a\.sub\?trip\.rows\[0\]\.captain_id:trip\.rows\[0\]\.customer_id/);
});
