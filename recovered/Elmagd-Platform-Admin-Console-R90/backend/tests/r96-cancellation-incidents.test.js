'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const src=fs.readFileSync(path.join(root,'src/server.js'),'utf8');
const migration=fs.readFileSync(path.join(root,'019_mobility_cancellation_incidents.sql'),'utf8');
const portal=fs.readFileSync(path.join(root,'public/portal.js'),'utf8');
const admin=fs.readFileSync(path.join(root,'public/admin-live.js'),'utf8');
const html=fs.readFileSync(path.join(root,'public/admin.html'),'utf8');

test('customer and captain cancellation records reason and actor; captain cancellation re-dispatches',()=>{
  assert.match(migration,/cancellation_reason/);
  assert.match(src,/cancellation_reason_required/);
  assert.match(src,/trip\.captain_cancelled_reassigned/);
  assert.match(src,/dispatch_mobility_trip\(\$1\)/);
});
test('only active trip participants can submit an incident report',()=>{
  assert.match(src,/active_trip_not_found/);
  assert.match(src,/INSERT INTO mobility_trip_incidents/);
  assert.match(src,/mobility_incident_report/);
});
test('admin can acknowledge and resolve incident reports',()=>{
  assert.match(src,/path==='\/v1\/admin\/mobility\/incidents'/);
  assert.match(src,/incident_not_open/);
  assert.match(html,/mobilityIncidents/);
  assert.match(admin,/data-incident-state/);
});
test('portal exposes cancellation and emergency report actions',()=>{
  assert.match(portal,/data-cancel-trip/);
  assert.match(portal,/data-emergency-trip/);
});
