'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const src=fs.readFileSync(require('node:path').join(__dirname,'../src/server.js'),'utf8');

function routeBetween(start,end){const a=src.indexOf(start);assert.notEqual(a,-1,`missing route ${start}`);const b=src.indexOf(end,a);assert.notEqual(b,-1,`missing route end ${end}`);return src.slice(a,b);}

test('transaction helper always commits successful work and rolls back failed work',()=>{
  assert.match(src,/async function withTransaction\(work\)[\s\S]*?BEGIN[\s\S]*?await work\(client\)[\s\S]*?COMMIT[\s\S]*?ROLLBACK[\s\S]*?client\.release\(\)/);
});

test('mobility completion and cash receipt settlement are separately atomic',()=>{
  const status=routeBetween("if(method==='POST' && tripStatus)","const accept=");
  const receipt=routeBetween("if(method==='POST'&&cashReceived)","const tripRating=");
  assert.match(status,/withTransaction\(async c=>/);
  assert.match(status,/c\.query\(`UPDATE mobility_trips/);
  assert.match(status,/c\.query\(`INSERT INTO service_events/);
  assert.doesNotMatch(status,/accrueCommissionSafely/);
  assert.match(receipt,/withTransaction\(async c=>/);
  assert.match(receipt,/UPDATE mobility_trips SET payment_state='paid'/);
  assert.match(receipt,/INSERT INTO service_events/);
  assert.match(receipt,/accrueCommissionSafely\(c,'mobility'/);
});

test('marketplace order state, event and commission share one transaction',()=>{
  const r=routeBetween("if(method==='POST' && orderStatus)","const shipmentStatus=");
  assert.match(r,/withTransaction\(async c=>/);
  assert.match(r,/c\.query\(`UPDATE marketplace_orders/);
  assert.match(r,/c\.query\(`INSERT INTO service_events/);
  assert.match(r,/accrueCommissionSafely\(c,'marketplace'/);
});

test('carrier shipment state, event and commission share one transaction',()=>{
  const r=routeBetween("if(method==='POST' && shipmentStatus)","const events=");
  assert.match(r,/withTransaction\(async c=>/);
  assert.match(r,/c\.query\(`UPDATE carrier_shipments/);
  assert.match(r,/c\.query\(`INSERT INTO service_events/);
  assert.match(r,/accrueCommissionSafely\(c,'carrier_delivery'/);
});

test('engineering project creation and admin state changes atomically append audit events',()=>{
  const create=routeBetween("if(method==='POST'&&path==='/v1/engineering/projects')","if(method==='GET'&&path==='/v1/engineering/projects/mine')");
  const state=routeBetween("if(method==='POST'&&projectState)","if(method==='GET'&&path==='/v1/notifications')");
  for(const r of [create,state]){assert.match(r,/withTransaction\(async c=>/);assert.match(r,/INSERT INTO service_events/);}
});

test('courier assignment and trip fare plus audit event are atomic',()=>{
  const assign=routeBetween("if(method==='POST' && path==='/v1/carrier/shipments/assign')","if(method==='POST' && path==='/v1/marketplace/stores')");
  const fare=routeBetween("if(method==='POST'&&setTripFare)","if(method==='GET' && path==='/v1/admin/commission-ledger')");
  for(const r of [assign,fare]){assert.match(r,/withTransaction\(async c=>/);assert.match(r,/INSERT INTO service_events/);}
});

test('partner and store review decisions plus account state changes are atomic with audit events',()=>{
  const review=routeBetween("const actorReject=", "// Merchant controls preparation;");
  for(const start of ["if(method==='POST'&&actorReject)","if(method==='POST'&&storeReject)","if(method==='POST'&&actorState)","if(method==='POST' && actorApproval)","if(method==='POST' && storeApproval)"]){
    const at=review.indexOf(start);assert.notEqual(at,-1,`missing ${start}`);
    const next=review.indexOf("\n  const ",at+1);const r=review.slice(at,next===-1?review.length:next);
    assert.match(r,/withTransaction\(async c=>/);assert.match(r,/INSERT INTO service_events/);
  }
});

test('marketplace courier assignment and audit event are atomic',()=>{
  const r=routeBetween("if(method==='POST' && path==='/v1/marketplace/orders/assign')","if(method==='GET'&&path==='/v1/admin/mobility/trips/open')");
  assert.match(r,/withTransaction\(async c=>/);
  assert.match(r,/UPDATE marketplace_orders/);
  assert.match(r,/INSERT INTO service_events/);
});
