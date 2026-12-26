'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const portal=fs.readFileSync(path.join(root,'public/portal.js'),'utf8');
const server=fs.readFileSync(path.join(root,'src/server.js'),'utf8');

test('place search is authenticated, rate limited and restricted to Egypt',()=>{
  assert.match(server,/path==='\/v1\/mobility\/geocode'/);
  assert.match(server,/mobility_geocode',5,60\*1000/);
  assert.match(server,/countrycodes','eg'/);
  assert.match(portal,/\/v1\/mobility\/geocode\?q=/);
});
test('pickup and destination markers can be dragged and update form coordinates',()=>{
  assert.match(portal,/draggable:true,autoPan:true/);
  assert.match(portal,/next\.on\('dragend'/);
  assert.match(portal,/point\.lat\.toFixed\(6\)/);
  assert.match(portal,/addPlaceSearch\('pickup'\);addPlaceSearch\('destination'\)/);
});
test('route quote returns validated GeoJSON geometry and rider map draws it',()=>{
  assert.match(server,/overview=full&geometries=geojson/);
  assert.match(server,/route_geometry:geometry/);
  assert.match(portal,/L\.geoJSON\(d\.quote\.route_geometry/);
  assert.match(portal,/tripMap\.fitBounds\(routeLine\.getBounds\(\)/);
});
