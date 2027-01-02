'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const html=fs.readFileSync(path.join(root,'public/portal.html'),'utf8');
const portal=fs.readFileSync(path.join(root,'public/portal.js'),'utf8');
const server=fs.readFileSync(path.join(root,'src/server.js'),'utf8');

test('captain partner form collects vehicle identification and service area',()=>{
  for(const name of ['vehicle_type','vehicle_model','vehicle_year','vehicle_plate','service_area'])assert.match(html,new RegExp('name="'+name+'"'));
  assert.match(html,/captainVehicleFields/);
});
test('vehicle details are sent only as profile metadata on partner application',()=>{
  assert.match(portal,/data\.profile=\{\}/);
  assert.match(portal,/profileFields=\['vehicle_type','vehicle_model','vehicle_year','vehicle_plate','service_area'\]/);
  assert.match(portal,/\/v1\/partners\/applications/);
});
test('backend stores partner profile metadata in actor_profiles for admin review',()=>{
  assert.match(server,/INSERT INTO actor_profiles\(actor_id,profile\)/);
  assert.match(server,/JSON\.stringify\(profile\)/);
  assert.match(server,/captain_vehicle_profile_incomplete/);
});
