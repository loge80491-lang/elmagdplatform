'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'..');
const server=fs.readFileSync(path.join(root,'src','server.js'),'utf8');
const portal=fs.readFileSync(path.join(root,'public','portal.js'),'utf8');

test('captain availability read is authenticated, self-scoped, and applies the dispatch freshness window',()=>{
  const start=server.indexOf("if(method==='GET'&&path==='/v1/captain/availability')");
  const end=server.indexOf("if(method==='POST'&&path==='/v1/captain/availability')",start);
  assert.ok(start>=0&&end>start,'captain availability GET route must exist');
  const route=server.slice(start,end);
  assert.match(route,/needAuth\(req,res,\['captain'\]\)/);
  assert.match(route,/WHERE captain_id=\$1/);
  assert.match(route,/last_seen_at>now\(\)-interval '90 seconds'/);
  assert.match(route,/online:Boolean\(row\.is_online&&row\.fresh\)/);
  assert.match(route,/is_online:false/);
});

test('portal restores a captain session presence state before rendering availability controls',()=>{
  const render=portal.slice(portal.indexOf('async function render()'),portal.indexOf('function stopCaptainLocationSharing'));
  assert.ok(render.startsWith("async function render(){if(actor.kind==='captain'&&actor.state==='approved'&&!captainPresenceInitialized){"),'only approved captains should load their live availability');
  assert.ok(render.indexOf("api('/v1/captain/availability')")>=0);
  assert.ok(render.indexOf("api('/v1/captain/availability')")<render.indexOf('actions();'),'presence must be loaded before the button label is rendered');
  assert.match(render,/captainOnline=Boolean\(presence\.availability\?\.online\)/);
  assert.match(render,/captainHeartbeat=setInterval/);
  assert.match(portal,/captainPresenceInitialized=false/);
});
