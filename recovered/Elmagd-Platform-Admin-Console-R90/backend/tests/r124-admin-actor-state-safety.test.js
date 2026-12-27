'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'..');
const server=fs.readFileSync(path.join(root,'src','server.js'),'utf8');
const admin=fs.readFileSync(path.join(root,'public','admin-live.js'),'utf8');

test('suspended captains do not receive an unsupported reactivation control',()=>{
  const start=server.indexOf('const actorState=path.match(');
  const end=server.indexOf("if(method==='GET'&&path==='/v1/captain/documents/mine')",start);
  assert.ok(start>=0&&end>start,'admin actor state route must exist');
  const route=server.slice(start,end);
  assert.match(route,/needAuth\(req,res,\['admin'\]\)/);
  assert.match(route,/identity\.rows\[0\]\.kind==='captain'&&next==='approved'/);
  assert.match(route,/kind='captain' AND \$2::text IN \('suspended','inactive'\)/);
  assert.doesNotMatch(route,/kind='captain' AND \$2::text IN \([^)]*'active'/);
  assert.match(admin,/x\.kind==='captain'&&\['suspended','inactive'\]\.includes\(x\.state\)/);
  assert.match(admin,/التفعيل غير متاح حاليًا/);
  assert.match(admin,/if\(stateActor&&stateActor\.dataset\.state!=='pending'\)/);
});

test('captain suspension is blocked during active trips and revokes stale tokens',()=>{
  const start=server.indexOf('const actorState=path.match(');
  const end=server.indexOf("if(method==='GET'&&path==='/v1/captain/documents/mine')",start);
  const route=server.slice(start,end);
  assert.match(route,/t\.state IN \('accepted','arriving','in_progress'\)/);
  assert.match(route,/captain_has_active_trip/);
  assert.match(route,/token_version=token_version\+1/);
  assert.match(route,/SET is_online=false,latitude=NULL,longitude=NULL/);
  assert.match(route,/status='expired',responded_at=now\(\)/);
  assert.match(route,/account\.state_changed/);
});

test('partner and store rejection require a reason and record an audit event',()=>{
  const actorStart=server.indexOf('const actorReject=path.match(');
  const storeStart=server.indexOf('const storeReject=path.match(',actorStart);
  const stateStart=server.indexOf('const actorState=path.match(',storeStart);
  assert.ok(actorStart>=0&&storeStart>actorStart&&stateStart>storeStart,'admin rejection routes must exist');
  const actorRoute=server.slice(actorStart,storeStart);
  const storeRoute=server.slice(storeStart,stateStart);
  for(const route of [actorRoute,storeRoute]){
    assert.match(route,/needAuth\(req,res,\['admin'\]\)/);
    assert.match(route,/reason\.length<3\|\|reason\.length>500/);
    assert.match(route,/state='inactive'/);
    assert.match(route,/service_events/);
    assert.match(route,/rejected/);
  }
  assert.match(admin,/سبب رفض طلب الشريك/);
  assert.match(admin,/سبب رفض المتجر/);
});
