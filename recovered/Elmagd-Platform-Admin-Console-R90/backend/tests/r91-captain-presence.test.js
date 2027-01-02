'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const src=fs.readFileSync(path.join(root,'src/server.js'),'utf8');
const migration=fs.readFileSync(path.join(root,'014_mobility_captain_presence.sql'),'utf8');

test('captain availability requires an approved captain and explicit boolean state',()=>{
  assert.match(src,/path==='\/v1\/captain\/availability'[\s\S]{0,180}needAuth\(req,res,\['captain'\]\)/);
  assert.match(src,/online_boolean_required/);
  assert.match(src,/valid_location_required/);
});
test('captain presence stores validated coordinates and heartbeat timestamps',()=>{
  assert.match(src,/INSERT INTO mobility_captain_presence/);
  assert.match(src,/ON CONFLICT\(captain_id\) DO UPDATE/);
  assert.match(migration,/mobility_presence_coordinate_pair/);
  assert.match(migration,/mobility_captain_presence_online_idx/);
});
test('presence migration protects coordinate ranges and actor ownership',()=>{
  assert.match(migration,/REFERENCES actors\(id\) ON DELETE CASCADE/);
  assert.match(migration,/latitude BETWEEN -90 AND 90/);
  assert.match(migration,/longitude BETWEEN -180 AND 180/);
});

test('captain portal exposes an online toggle and periodic location heartbeat',()=>{
  const ui=fs.readFileSync(path.join(root,'public/portal.js'),'utf8');
  assert.match(ui,/id=\\?"captainAvailability/);
  assert.match(ui,/async function refreshCaptainPresence\(\)/);
  assert.match(ui,/captainHeartbeat=setInterval\(\(\)=>refreshCaptainPresence\(\)\.catch\(\(\)=>\{\}\),30000\)/);
  assert.match(ui,/\/v1\/captain\/availability/);
  assert.match(ui,/online:false/);
});
