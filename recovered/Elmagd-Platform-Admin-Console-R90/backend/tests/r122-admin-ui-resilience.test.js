'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const admin=fs.readFileSync(path.join(__dirname,'..','public','admin-live.js'),'utf8');

test('admin dashboard remains usable when captain document storage is intentionally disabled',()=>{
  assert.match(admin,/api\('\/v1\/admin\/captain-documents\?state=submitted'\)\.catch\(err=>\{if\(err\.message==='captain_documents_not_configured'\)return\{documents:\[\],disabled:true\};throw err;\}\)/);
  assert.match(admin,/captainDocuments\.disabled\s*\?/);
  assert.match(admin,/مراجعة المستندات غير مفعلة/);
});

test('pending actors are directed to the application review queue, not the account-state endpoint',()=>{
  assert.match(admin,/x\.state==='pending'\s*\?\s*'<button class="ghost" disabled title="يراجع من قائمة الطلبات">مراجعة من الطلبات<\/button>'/);
  assert.match(admin,/data-actor-state="\$\{esc\(x\.id\)\}"/);
  assert.match(admin,/if\(stateActor&&stateActor\.dataset\.state!=='pending'\)/);
  assert.match(admin,/stateActor\.dataset\.state==='pending'/);
});

test('admin UI still escapes all actor-controlled values before rendering tables and action attributes',()=>{
  assert.match(admin,/const esc=v=>String\(v\?\?''\)\.replace/);
  assert.match(admin,/esc\(x\.display_name\)/);
  assert.match(admin,/esc\(x\.id\)/);
});
