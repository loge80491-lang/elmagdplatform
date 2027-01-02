'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const src=fs.readFileSync(path.join(root,'src/server.js'),'utf8');
const migration=fs.readFileSync(path.join(root,'018_mobility_cash_ratings.sql'),'utf8');
const portal=fs.readFileSync(path.join(root,'public/portal.js'),'utf8');

test('cash is the only enabled payment method and receipt state is constrained',()=>{
  assert.match(migration,/payment_method='cash'/);
  assert.match(migration,/payment_state IN \('pending','paid'\)/);
  assert.match(migration,/mobility_cash_receipt_bundle_check/);
});
test('captain confirms cash only after trip completion and commission accrues on receipt',()=>{
  assert.match(src,/needAuth\(req,res,\['captain'\]\)/);
  assert.match(src,/state='completed' AND payment_method='cash' AND payment_state='pending'/);
  assert.match(src,/trip\.cash_received/);
  assert.match(src,/accrueCommissionSafely\(c,'mobility',cashReceived\[1\]\)/);assert.match(fs.readFileSync(path.join(root,'018_mobility_cash_ratings.sql'),'utf8'),/state='completed' AND payment_state='paid'/);
});
test('both trip participants can rate each other once after completion',()=>{
  assert.match(migration,/UNIQUE\(trip_id,rater_id\)/);
  assert.match(src,/trip_not_completed/);
  assert.match(src,/INSERT INTO mobility_trip_ratings/);
  assert.match(src,/rated_by_me/);
});
test('portal exposes cash receipt and mutual rating controls',()=>{
  assert.match(portal,/data-cash-received/);
  assert.match(portal,/data-rate-trip/);
  assert.match(portal,/الدفع: نقدًا/);
});
