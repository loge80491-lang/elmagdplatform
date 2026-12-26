'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const src=fs.readFileSync(path.join(root,'src/server.js'),'utf8');
const portal=fs.readFileSync(path.join(root,'public/portal.js'),'utf8');

test('captain location API returns latitude, longitude and updated_at fields consumed by the rider portal',()=>{
  assert.match(src,/captain_lat AS latitude,captain_lng AS longitude,captain_location_at AS updated_at/);
  assert.match(portal,/d\.location\.latitude/);
  assert.match(portal,/d\.location\.longitude/);
  assert.match(portal,/d\.location\.updated_at/);
});
test('rider portal polls current trip location while trip is active',()=>{
  assert.match(portal,/setInterval\(poll,15000\)/);
  assert.match(portal,/\/v1\/mobility\/trips\/\$\{id\}\/location/);
});
