'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../src/server.js'),'utf8');
function routeBetween(start,end){const a=src.indexOf(start);assert.notEqual(a,-1,`missing route ${start}`);const b=src.indexOf(end,a);assert.notEqual(b,-1,`missing route end ${end}`);return src.slice(a,b);}
test('merchant store creation commits its audit event atomically',()=>{const r=routeBetween("if(method==='POST' && path==='/v1/marketplace/stores')","if(method==='GET'&&path==='/v1/merchant/products/mine')");assert.match(r,/withTransaction\(async c=>/);assert.match(r,/INSERT INTO marketplace_stores/);assert.match(r,/store\.created/);assert.match(r,/INSERT INTO service_events/);});
test('merchant product update locks owned product and records before/after atomically',()=>{const r=routeBetween("if(method==='POST'&&updateProduct)","if(method==='POST' && path==='/v1/marketplace/products')");assert.match(r,/withTransaction\(async c=>/);assert.match(r,/FOR UPDATE OF p/);assert.match(r,/product\.updated/);assert.match(r,/before:old\.rows\[0\]/);assert.match(r,/after:/);assert.match(r,/INSERT INTO service_events/);});
test('merchant product creation and audit event are atomic',()=>{const r=routeBetween("if(method==='POST' && path==='/v1/marketplace/products')","if(method==='GET'&&path==='\/v1\/marketplace\/stores')");assert.match(r,/withTransaction\(async c=>/);assert.match(r,/INSERT INTO marketplace_products/);assert.match(r,/product\.created/);assert.match(r,/INSERT INTO service_events/);});
