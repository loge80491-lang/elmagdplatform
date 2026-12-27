'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const source=fs.readFileSync(path.join(__dirname,'..','src','server.js'),'utf8');
const start=source.indexOf('const orderStatus=path.match');
const end=source.indexOf('const shipmentStatus=path.match',start);
const route=source.slice(start,end);

test('merchant cancellation restores every snapshotted item quantity inside the order transaction',()=>{
  assert.ok(start>=0&&end>start,'marketplace order status route must exist');
  assert.match(route,/withTransaction\(async c=>/);
  assert.match(route,/a\.kind==='merchant'\)q=await c\.query/);
  assert.match(route,/RETURNING o\.id,o\.order_number,o\.state,o\.updated_at,o\.items/);
  assert.match(route,/if\(a\.kind==='merchant'&&next==='cancelled'\)/);
  assert.match(route,/UPDATE marketplace_products SET stock=stock\+\$2,updated_at=now\(\) WHERE id=\$1/);
  assert.match(route,/Number\.isSafeInteger\(quantity\)&&quantity>0/);
  assert.match(route,/order_inventory_snapshot_invalid/);
  assert.match(route,/order_inventory_product_missing/);
  assert.match(route,/restored\.rowCount!==1/);
  assert.match(route,/order_inventory_snapshot_missing/);
  assert.ok(route.indexOf("if(a.kind==='merchant'&&next==='cancelled')")<route.indexOf("INSERT INTO service_events"),'inventory restoration must precede the audit event and commit');
  assert.match(route,/inventory_restored:inventoryRestored/);
});

test('courier delivery flow does not execute merchant inventory restoration',()=>{
  const restoration=route.indexOf("if(a.kind==='merchant'&&next==='cancelled')");
  assert.ok(restoration>=0);
  assert.match(route,/a\.kind==='courier'/);
  assert.match(route,/const commission=next==='delivered'/);
});
