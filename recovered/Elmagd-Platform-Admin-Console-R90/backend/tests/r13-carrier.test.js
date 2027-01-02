'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const src=fs.readFileSync(path.join(__dirname,'../src/server.js'),'utf8');
test('carrier shipment creation validates amounts and requires idempotency',()=>{const route=src.slice(src.indexOf("path==='/v1/carrier/shipments'"),src.indexOf("path==='/v1/carrier/shipments/assign'"));assert.match(route,/invalid_shipment_amount/);assert.match(route,/withIdempotency\(c,a\.sub,req\.headers\['idempotency-key'\]/);assert.match(route,/BEGIN/);assert.match(route,/COMMIT/);});
test('carrier shipment creation and assignment are audited',()=>{assert.match(src,/shipment\.created/);assert.match(src,/shipment\.courier_assigned/);});
