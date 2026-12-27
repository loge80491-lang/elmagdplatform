'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const server=fs.readFileSync(path.join(root,'src/server.js'),'utf8');
const admin=fs.readFileSync(path.join(root,'public/admin-live.js'),'utf8');

test('captain partner applications accept only validated vehicle profile fields',()=>{
  for(const field of ['vehicle_type','vehicle_model','vehicle_year','vehicle_plate','service_area'])assert.ok(server.includes(field));
  assert.match(server,/kind==='captain'/);
  assert.match(server,/captain_vehicle_profile_incomplete/);
  assert.match(server,/!\/\^\\d\{4\}\$\/\.test/);
  assert.match(server,/JSON\.stringify\(profile\)/);
});

test('captain approval is blocked until document verification exists',()=>{
  assert.match(server,/captain_document_verification_not_available/);
  assert.match(server,/SELECT id,kind FROM actors WHERE id=\$1 AND state='pending'.*FOR UPDATE/);
});

test('admin queue explains why captain approval is withheld',()=>{
  assert.match(admin,/لا يمكن اعتماد الكابتن إلا بعد التحقق من مستندي الهوية والمركبة من قائمة مراجعة المستندات/);
  assert.match(admin,/isCaptain\?'':/);
  assert.match(admin,/data-reject-actor/);
});

test('generic admin state changes cannot approve or reactivate captains',()=>{
  const start=server.indexOf('const actorState=');
  const end=server.indexOf('const actorApproval=',start);
  assert.ok(start>=0 && end>start,'admin actor-state route must remain present');
  const route=server.slice(start,end);
  assert.ok(route.includes("kind IN ('courier','carrier','merchant') AND $2::text IN ('approved','suspended','inactive')"));
  assert.ok(route.includes("kind='captain' AND $2::text IN ('suspended','inactive')"));
  assert.ok(!route.includes("kind IN ('captain','courier','carrier','merchant') AND $2 IN ('approved'"));
});
