'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const html=fs.readFileSync(path.join(root,'public/portal.html'),'utf8');
const portal=fs.readFileSync(path.join(root,'public/portal.js'),'utf8');
const css=fs.readFileSync(path.join(root,'public/portal.css'),'utf8');
const server=fs.readFileSync(path.join(root,'src/server.js'),'utf8');

test('mobility portal loads a pinned Leaflet release with subresource integrity',()=>{
  assert.match(html,/leaflet@1\.9\.4\/dist\/leaflet\.css/);
  assert.match(html,/leaflet@1\.9\.4\/dist\/leaflet\.js/);
  assert.match(html,/integrity="sha256-[A-Za-z0-9+/=]+"/);
  assert.match(html,/crossorigin="anonymous"/);
});
test('CSP permits only the pinned map asset host, OpenStreetMap tiles, and official portal embed origins',()=>{
  assert.match(server,/script-src 'self' https:\/\/unpkg\.com/);
  assert.match(server,/style-src 'self' https:\/\/unpkg\.com/);
  assert.match(server,/https:\/\/\*\.tile\.openstreetmap\.org/);
  assert.match(server,/connect-src 'self'/);
  assert.match(server,/frame-ancestors https:\/\/elmagdeg\.com https:\/\/www\.elmagdeg\.com/);
  assert.doesNotMatch(server,/frame-ancestors 'none'/);
});
test('customer can choose pickup and destination coordinates by clicking the map',()=>{
  assert.match(portal,/tripMapTarget/);
  assert.match(portal,/tripMap\.on\('click'/);
  assert.match(portal,/setTripPoint\(mapSelect\.value,e\.latlng\.lat,e\.latlng\.lng\)/);
  assert.match(portal,/pickup_latitude/);
  assert.match(portal,/destination_longitude/);
  assert.match(portal,/OpenStreetMap contributors/);
});
test('map remains optional when Leaflet cannot load and coordinates can still be entered manually',()=>{
  assert.match(portal,/if\(window\.L\)/);
  assert.match(portal,/تعذر تحميل مكتبة الخريطة/);
  assert.match(css,/\.trip-map\{/);
});
