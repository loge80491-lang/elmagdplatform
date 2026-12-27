'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const source=fs.readFileSync(path.join(__dirname,'..','src','server.js'),'utf8');

test('marketplace order creation is customer-only, idempotent, stock-locked, and snapshots prices',()=>{
  const start=source.indexOf("if(method==='POST' && path==='/v1/marketplace/orders')");
  const end=source.indexOf("const cancelOrder=",start);
  assert.ok(start>=0&&end>start,'marketplace order creation route must exist');
  const route=source.slice(start,end);
  assert.match(route,/needAuth\(req,res,\['customer'\]\)/);
  assert.match(route,/withIdempotency\(c,a\.sub,req\.headers\['idempotency-key'\]/);
  assert.match(route,/ORDER BY id FOR UPDATE/);
  assert.match(route,/unit_price:unitCents\/100/);
  assert.match(route,/state='approved'/);
  assert.match(route,/stock=stock-\$2/);
});

test('customer order cancellation is owner-scoped, locked, state-limited, and restores inventory transactionally',()=>{
  const start=source.indexOf('const cancelOrder=');
  const end=source.indexOf("if(method==='POST' && path==='/v1/marketplace/orders/assign')",start);
  assert.ok(start>=0&&end>start,'order cancellation route must exist');
  const route=source.slice(start,end);
  assert.match(route,/needAuth\(req,res,\['customer'\]\)/);
  assert.match(route,/customer_id=\$2 FOR UPDATE/);
  assert.match(route,/\['placed','confirmed'\]/);
  assert.match(route,/stock=stock\+\$2/);
  assert.match(route,/BEGIN/);
  assert.match(route,/COMMIT/);
  assert.match(route,/ROLLBACK/);
});

test('merchant order assignment is scoped to the merchant store and an approved courier',()=>{
  const start=source.indexOf("if(method==='POST' && path==='/v1/marketplace/orders/assign')");
  const end=source.indexOf("if(method==='GET'&&path==='/v1/admin/mobility/trips/open')",start);
  assert.ok(start>=0&&end>start,'marketplace courier assignment route must exist');
  const route=source.slice(start,end);
  assert.match(route,/needAuth\(req,res,\['merchant'\]\)/);
  assert.match(route,/s\.merchant_id=\$2/);
  assert.match(route,/o\.state='ready'/);
  assert.match(route,/o\.courier_id IS NULL/);
  assert.match(route,/x\.kind='courier' AND x\.state='approved'/);
});

test('marketplace status changes are limited to the owning merchant or assigned courier and exact transitions',()=>{
  const start=source.indexOf('const orderStatus=');
  const end=source.indexOf('const shipmentStatus=',start);
  assert.ok(start>=0&&end>start,'marketplace order status route must exist');
  const route=source.slice(start,end);
  assert.match(route,/needAuth\(req,res,\['merchant','courier'\]\)/);
  assert.match(route,/s\.merchant_id=\$2/);
  assert.match(route,/courier_id=\$2/);
  assert.match(route,/state='assigned'.*picked_up/);
  assert.match(route,/state='in_transit'.*delivered/);
});

test('carrier shipment creation and assignment are carrier-owned and idempotent',()=>{
  const start=source.indexOf("if(method==='POST' && path==='/v1/carrier/shipments')");
  const end=source.indexOf("if(method==='POST' && path==='/v1/marketplace/stores')",start);
  assert.ok(start>=0&&end>start,'carrier shipment routes must exist');
  const route=source.slice(start,end);
  assert.match(route,/needAuth\(req,res,\['carrier'\]\)/);
  assert.match(route,/withIdempotency\(c,a\.sub,req\.headers\['idempotency-key'\]/);
  assert.match(route,/WHERE s\.id=\$1 AND s\.carrier_id=\$2/);
  assert.match(route,/x\.kind='courier' AND x\.state='approved'/);
});

test('courier shipment status is scoped to the assigned courier and valid predecessor state',()=>{
  const start=source.indexOf('const shipmentStatus=');
  const end=source.indexOf('const events=',start);
  assert.ok(start>=0&&end>start,'shipment status route must exist');
  const route=source.slice(start,end);
  assert.match(route,/needAuth\(req,res,\['carrier','courier'\]\)/);
  assert.match(route,/carrier_id=\$2/);
  assert.match(route,/courier_id=\$2/);
  assert.match(route,/state='assigned'.*picked_up/);
  assert.match(route,/state='picked_up'.*in_transit/);
});

test('public tracking is rate-limited and exposes no sender, recipient, address, or contact fields',()=>{
  assert.match(source,/public_tracking/);
  const start=source.indexOf("const track=path.match");
  const end=source.indexOf("return json(res,404,{error:'not_found'})",start);
  assert.ok(start>=0&&end>start,'public tracking route must exist');
  const route=source.slice(start,end);
  assert.match(route,/SELECT tracking_code,state,created_at,updated_at,delivered_at/);
  for(const privateField of ['sender','recipient','pickup','destination','phone','email','address']){
    assert.doesNotMatch(route,new RegExp('SELECT[^;]*\\b'+privateField+'\\b','i'));
  }
});

test('event history is restricted to an order, shipment, or trip participant',()=>{
  const start=source.indexOf('const events=');
  const end=source.indexOf("if(method==='GET' && path==='/v1/marketplace/orders/mine')",start);
  assert.ok(start>=0&&end>start,'event history route must exist');
  const route=source.slice(start,end);
  assert.match(route,/needAuth\(req,res\)/);
  assert.match(route,/o\.customer_id=\$2 OR o\.courier_id=\$2 OR st\.merchant_id=\$2/);
  assert.match(route,/s\.carrier_id=\$2 OR s\.courier_id=\$2/);
});
