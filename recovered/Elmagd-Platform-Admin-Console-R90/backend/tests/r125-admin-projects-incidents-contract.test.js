'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'..');
const server=fs.readFileSync(path.join(root,'src','server.js'),'utf8');
const admin=fs.readFileSync(path.join(root,'public','admin-live.js'),'utf8');

test('admin project state controls match the API transition matrix',()=>{
  const start=server.indexOf('const projectState=path.match(');
  const end=server.indexOf("if(method==='GET'&&path==='/v1/notifications')",start);
  assert.ok(start>=0&&end>start,'admin project state route must exist');
  const route=server.slice(start,end);
  const transitions=[
    "state='requested' AND $2 IN ('under_review','cancelled')",
    "state='under_review' AND $2 IN ('quoted','approved','cancelled')",
    "state='quoted' AND $2 IN ('approved','cancelled')",
    "state='approved' AND $2 IN ('in_progress','cancelled')",
    "state='in_progress' AND $2 IN ('completed','cancelled')"
  ];
  for(const transition of transitions) assert.ok(route.includes(transition),transition);
  assert.match(route,/needAuth\(req,res,\['admin'\]\)/);
  assert.match(route,/project\.\$\{next\}/);
  assert.match(admin,/requested:\['under_review','cancelled'\]/);
  assert.match(admin,/under_review:\['quoted','approved','cancelled'\]/);
  assert.match(admin,/quoted:\['approved','cancelled'\]/);
  assert.match(admin,/approved:\['in_progress','cancelled'\]/);
  assert.match(admin,/in_progress:\['completed','cancelled'\]/);
});

test('admin project quotes are restricted to reviewable states and audited',()=>{
  const start=server.indexOf('const projectQuotes=path.match(');
  const end=server.indexOf('const customerProjectQuotes=',start);
  assert.ok(start>=0&&end>start,'admin project quote route must exist');
  const route=server.slice(start,end);
  assert.match(route,/needAuth\(req,res,\['admin'\]\)/);
  assert.match(route,/amount<=0/);
  assert.match(route,/description\.length<5/);
  assert.match(route,/!\['under_review','quoted'\]\.includes\(project\.rows\[0\]\.state\)/);
  assert.match(route,/SET state='quoted'/);
  assert.match(route,/project\.quote_offered/);
  assert.match(admin,/\/quotes/);
});

test('incident controls match allowed API states and preserve audit events',()=>{
  const start=server.indexOf('const incidentState=path.match(');
  const end=server.indexOf('const cashReceived=',start);
  assert.ok(start>=0&&end>start,'admin incident state route must exist');
  const route=server.slice(start,end);
  assert.match(route,/needAuth\(req,res,\['admin'\]\)/);
  assert.match(route,/!\['acknowledged','resolved'\]\.includes\(state\)/);
  assert.match(route,/state IN \('open','acknowledged'\)/);
  assert.match(route,/trip\.incident_state_changed/);
  assert.match(admin,/data-incident-state=\"acknowledged\"/);
  assert.match(admin,/data-incident-state=\"resolved\"/);
});
