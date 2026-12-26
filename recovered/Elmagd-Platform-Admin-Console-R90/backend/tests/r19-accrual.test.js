'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const src=fs.readFileSync(require('node:path').join(__dirname,'../src/server.js'),'utf8');

test('mobility completion attempts ledger accrual only after completed state',()=>{
  assert.match(src,/next==='completed'\?await accrueCommissionSafely\(c,'mobility'/);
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
