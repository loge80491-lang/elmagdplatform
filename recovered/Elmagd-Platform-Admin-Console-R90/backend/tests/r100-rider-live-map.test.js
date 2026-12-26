'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const portal=fs.readFileSync(path.join(root,'public/portal.js'),'utf8');
const css=fs.readFileSync(path.join(root,'public/portal.css'),'utf8');

test('rider active trip record contains a dedicated live map container',()=>{
  assert.match(portal,/trip-live-map-\$\{esc\(id\)\}/);
  assert.match(portal,/trip-location-status/);
});
test('rider map plots the authorized captain coordinates and updates the marker during polling',()=>{
  assert.match(portal,/L\.map\(mapNode/);
  assert.match(portal,/L\.circleMarker\(\[lat,lng\]/);
  assert.match(portal,/view\.marker\.setLatLng\(\[lat,lng\]\)/);
  assert.match(portal,/setInterval\(poll,15000\)/);
  assert.match(portal,/\/v1\/mobility\/trips\/\$\{id\}\/location/);
});
test('live tracking map has a responsive visible container',()=>{
  assert.match(css,/\.trip-live-map\{height:230px/);
});
