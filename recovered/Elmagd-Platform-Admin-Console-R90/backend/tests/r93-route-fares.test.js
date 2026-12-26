'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const src=fs.readFileSync(path.join(root,'src/server.js'),'utf8');
const migration=fs.readFileSync(path.join(root,'016_mobility_route_fares.sql'),'utf8');
const portal=fs.readFileSync(path.join(root,'public/portal.js'),'utf8');
const admin=fs.readFileSync(path.join(root,'public/admin-live.js'),'utf8');
const html=fs.readFileSync(path.join(root,'public/admin.html'),'utf8');

test('fare formula requires explicit admin configuration and records its owner',()=>{
  assert.match(migration,/CREATE TABLE IF NOT EXISTS mobility_fare_settings/);
  assert.match(migration,/updated_by uuid NOT NULL REFERENCES actors\(id\)/);
  assert.match(src,/mobility_fare_settings WHERE id=1/);
  assert.match(src,/invalid_mobility_fare_settings/);
});
test('route estimates require configured OSRM-compatible routing and validated coordinates',()=>{
  assert.match(src,/OSRM_BASE_URL/);
  assert.match(src,/routing_provider_not_configured/);
  assert.match(src,/AbortSignal\.timeout\(8000\)/);
  assert.match(src,/route_not_found/);
  assert.match(src,/path==='\/v1\/mobility\/estimate'/);
});
test('trip creation stores route distance, duration, and calculated fare before dispatch',()=>{
  assert.match(src,/distance_meters,duration_seconds,fare_amount,currency/);
  assert.match(src,/mobilityRouteQuote\(b\.pickup,b\.destination\)/);
  assert.match(portal,/destination_latitude/);
  assert.match(portal,/destination_longitude/);
  assert.match(portal,/احسب المسافة والوقت والأجرة/);
});
test('admin can configure automatic fare formula from the operations dashboard',()=>{
  assert.match(src,/path==='\/v1\/admin\/mobility\/pricing'/);
  assert.match(html,/mobilityPricingForm/);
  assert.match(admin,/api\('\/v1\/admin\/mobility\/pricing'/);
});
test('admin fare override is restricted to open trips and audited',()=>{
  assert.match(src,/trip_not_open_for_fare_override/);
  assert.match(src,/trip\.fare_overridden/);
});

test('routing configuration and coordinates reject blank or unsafe values',()=>{
  assert.match(src,/rawCoordinates\.some\(v=>v===null\|\|v===undefined\|\|String\(v\)\.trim\(\)===''/);
  assert.match(src,/baseUrl\.username\|\|baseUrl\.password/);
});
