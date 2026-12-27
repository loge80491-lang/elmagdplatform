'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const source=fs.readFileSync(path.join(__dirname,'..','src','server.js'),'utf8');

test('admin overview, actor directory, events, and commission ledger require admin authentication',()=>{
  const routes=[
    "if(method==='GET'&&path==='/v1/admin/actors')",
    "if(method==='GET' && path==='/v1/admin/overview')",
    "if(method==='GET' && path==='/v1/admin/events')",
    "if(method==='GET' && path==='/v1/admin/commission-ledger')"
  ];
  for(const marker of routes){
    const start=source.indexOf(marker);
    assert.ok(start>=0,marker);
    const route=source.slice(start,source.indexOf('\n  }',start)>start?source.indexOf('\n  }',start):start+2200);
    assert.match(route,/needAuth\(req,res,\['admin'\]\)/,marker);
  }
});

test('admin actor directory never exposes administrator accounts and validates filters',()=>{
  const start=source.indexOf("if(method==='GET'&&path==='/v1/admin/actors')");
  const end=source.indexOf("if(method==='GET' && path==='/v1/admin/overview')",start);
  assert.ok(start>=0&&end>start,'admin actor directory must exist');
  const route=source.slice(start,end);
  assert.match(route,/kind<>'admin'/);
  assert.match(route,/\['customer','captain','courier','carrier','merchant'\]/);
  assert.match(route,/\['pending','approved','active','suspended','inactive'\]/);
  assert.match(route,/LIMIT \$3/);
});

test('admin account state changes cannot manage admin identities and revoke existing tokens',()=>{
  const start=source.indexOf("const actorState=path.match");
  const end=source.indexOf("if(method==='GET'&&path==='/v1/notifications')",start);
  assert.ok(start>=0&&end>start,'admin actor-state route must exist');
  const route=source.slice(start,end);
  assert.match(route,/needAuth\(req,res,\['admin'\]\)/);
  assert.match(route,/identity\.rows\[0\]\.kind==='admin'/);
  assert.match(route,/kind<>'admin' FOR UPDATE/);
  assert.match(route,/token_version=token_version\+1/);
  assert.match(route,/captain_reapproval_requires_document_verification/);
});

test('admin commission-setting changes preserve history by closing the old effective row before inserting a new one',()=>{
  const start=source.indexOf("if(method==='POST' && path==='/v1/admin/commission-settings')");
  assert.ok(start>=0,'commission-setting mutation route must exist');
  const route=source.slice(start,source.indexOf('\n  }',start)>start?source.indexOf('\n  }',start):start+2400);
  assert.match(route,/needAuth\(req,res,\['admin'\]\)/);
  assert.match(route,/UPDATE service_commission_settings SET effective_until=now\(\) WHERE service_code=\$1 AND effective_until IS NULL/);
  assert.match(route,/INSERT INTO service_commission_settings\(service_code,rate_percent,created_by\)/);
  assert.match(route,/BEGIN/);
  assert.match(route,/COMMIT/);
  assert.match(route,/ROLLBACK/);
});

test('notifications are limited to the authenticated actor as a participant in each service record',()=>{
  const start=source.indexOf("if(method==='GET'&&path==='/v1/notifications')");
  const end=source.indexOf("if(method==='GET' && path==='/v1/me')",start);
  assert.ok(start>=0&&end>start,'notifications route must exist');
  const route=source.slice(start,end);
  assert.match(route,/needAuth\(req,res\)/);
  assert.match(route,/t\.customer_id=\$1 OR t\.captain_id=\$1/);
  assert.match(route,/s\.carrier_id=\$1 OR s\.courier_id=\$1/);
  assert.match(route,/o\.customer_id=\$1 OR o\.courier_id=\$1 OR st\.merchant_id=\$1/);
  assert.match(route,/p\.owner_id=\$1/);
  assert.match(route,/e\.actor_id=\$1/);
  assert.match(route,/ORDER BY e\.created_at DESC LIMIT 100/);
});

test('public notification route does not accept an actor identifier from query parameters',()=>{
  const start=source.indexOf("if(method==='GET'&&path==='/v1/notifications')");
  const end=source.indexOf("if(method==='GET' && path==='/v1/me')",start);
  assert.ok(start>=0&&end>start,'notifications route must exist');
  const route=source.slice(start,end);
  assert.match(route,/\[a\.sub\]/);
  assert.doesNotMatch(route,/url\.searchParams\.get\(['"](?:actor|user|account)_id['"]\)/);
});
