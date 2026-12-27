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

test('captain trip tracking retains the latest point and retries after reconnect',()=>{
  assert.match(portal,/pendingTripLocation=\{latitude:pos\.coords\.latitude,longitude:pos\.coords\.longitude,sequence:\+\+locationSequence\}/);
  assert.match(portal,/window\.addEventListener\('online'/);
  assert.match(portal,/window\.addEventListener\('offline'/);
  assert.match(portal,/if\(!locationTripId\|\|!pendingTripLocation\|\|locationSendInFlight\|\|!navigator\.onLine\)return/);
  assert.match(portal,/locationRetryTimer=setInterval\(\(\)=>\{if\(pendingTripLocation\)/);
  assert.match(portal,/pendingTripLocation\?\.sequence===point\.sequence/);
  assert.match(portal,/finally\{locationSendInFlight=false\}/);
  assert.match(portal,/سيعاد الإرسال تلقائياً عند عودة الاتصال/);
});
test('captain trip tracking clears pending retries when sharing stops or the trip ends',()=>{
  assert.match(portal,/pendingTripLocation=null;if\(locationRetryTimer\)clearInterval\(locationRetryTimer\)/);
});
