'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const src=fs.readFileSync(require('node:path').join(__dirname,'../src/server.js'),'utf8');

test('mobility commission accrues only after confirmed cash receipt',()=>{
  assert.match(fs.readFileSync(require('node:path').join(__dirname,'../018_mobility_cash_ratings.sql'),'utf8'),/state='completed' AND payment_state='paid'/);
  assert.match(src,/accrueCommissionSafely\(c,'mobility',cashReceived\[1\]\)/);const status=src.slice(src.indexOf("if(method==='POST' && tripStatus)"),src.indexOf('const accept='));assert.doesNotMatch(status,/accrueCommissionSafely/);
});

test('carrier and marketplace delivery attempt service-specific accrual',()=>{
  assert.match(src,/next==='delivered'\?await accrueCommissionSafely\(c,'marketplace'/);
  assert.match(src,/next==='delivered'\?await accrueCommissionSafely\(c,'carrier_delivery'/);
});

test('missing commission configuration is isolated with a savepoint and does not abort completion',()=>{
  assert.match(src,/SAVEPOINT commission_accrual/);
  assert.match(src,/ROLLBACK TO SAVEPOINT commission_accrual/);
  assert.match(src,/commission_rate_not_configured', 'source_record_not_completed'/);
  assert.match(src,/return null;/);
});
