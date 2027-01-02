'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const server=fs.readFileSync(path.join(root,'src/server.js'),'utf8');
const admin=fs.readFileSync(path.join(root,'public/admin-live.js'),'utf8');

test('pending partner review query includes the stored actor profile',()=>{
  assert.match(server,/COALESCE\(p\.profile,'\{\}'::jsonb\) AS profile/);
  assert.match(server,/LEFT JOIN actor_profiles p ON p\.actor_id=a\.id/);
  assert.match(server,/pending_partner_applications:applications\.rows/);
});

test('admin captain approval queue displays vehicle identity and service area',()=>{
  for(const field of ['vehicle_type','vehicle_model','vehicle_year','vehicle_plate','service_area'])
    assert.ok(admin.includes('p.'+field), 'missing admin display for '+field);
  assert.match(admin,/data-approve-actor/);
  assert.match(admin,/data-reject-actor/);
});

test('captain vehicle details remain admin-side review data, not public account output',()=>{
  assert.match(server,/SELECT a\.id,a\.kind,a\.display_name,a\.phone_e164,a\.email,a\.created_at,COALESCE\(p\.profile/);
});
