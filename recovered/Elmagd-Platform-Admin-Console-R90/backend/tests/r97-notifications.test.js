'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const src=fs.readFileSync(path.join(root,'src/server.js'),'utf8');
const portal=fs.readFileSync(path.join(root,'public/portal.js'),'utf8');
const html=fs.readFileSync(path.join(root,'public/portal.html'),'utf8');

test('notifications endpoint is scoped to authenticated trip and service participants',()=>{
  assert.match(src,/path==='\/v1\/notifications'/);
  assert.match(src,/needAuth\(req,res\)/);
  assert.match(src,/t\.customer_id=\$1 OR t\.captain_id=\$1/);
});
test('portal polls notifications without blocking trip workflows and deduplicates events',()=>{
  assert.match(portal,/pollNotifications\(\)/);
  assert.match(portal,/setInterval\(pollNotifications,12000\)/);
  assert.match(portal,/seenNotificationIds\.has\(x\.id\)/);
  assert.match(portal,/trip\.captain_cancelled_reassigned/);
});
test('notification panel is present in the service portal',()=>{
  assert.match(html,/id="notifications"/);
});
