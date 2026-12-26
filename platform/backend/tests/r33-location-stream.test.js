'use strict';const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const ui=fs.readFileSync(require('node:path').join(__dirname,'../public/portal.js'),'utf8');
test('captain can start and stop a browser location watch',()=>{assert.match(ui,/navigator\.geolocation\.watchPosition/);assert.match(ui,/navigator\.geolocation\.clearWatch/);});
test('location updates are throttled and customer location is polled',()=>{assert.match(ui,/Date\.now\(\)-lastLocationSent<6000/);assert.match(ui,/setInterval\(poll,15000\)/);});
test('customer map link uses returned coordinates and opens safely',()=>{assert.match(ui,/google\.com\/maps\?q=/);assert.match(ui,/rel=\\?"noopener noreferrer/);});
