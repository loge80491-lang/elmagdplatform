'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const server=fs.readFileSync(path.join(__dirname,'..','src','server.js'),'utf8');
const start=server.indexOf("if(method==='POST'&&path==='/v1/captain/availability')");
const end=server.indexOf("if(method==='POST' && path==='/v1/mobility/trips')",start);
const route=server.slice(start,end);

test('fresh captain heartbeats update presence without rescanning pending trips',()=>{
  assert.ok(start>=0&&end>start,'captain availability route must exist');
  assert.match(route,/SELECT \(is_online AND last_seen_at>now\(\)-interval '90 seconds'\) AS fresh/);
  assert.match(route,/FROM mobility_captain_presence WHERE captain_id=\$1/);
  assert.match(route,/const wasFresh=Boolean\(prior\.rows\[0\]\?\.fresh\)/);
  assert.match(route,/if\(online&&!wasFresh\)/);
  assert.ok(route.indexOf("if(online&&!wasFresh)")<route.indexOf("SELECT dispatch_expired_mobility_offers()"));
  assert.ok(route.indexOf("if(online&&!wasFresh)")<route.indexOf("SELECT id FROM mobility_trips WHERE captain_id IS NULL AND state='requested'"));
  assert.match(route,/for\(const trip of pending\.rows\) await pool\.query\('SELECT dispatch_mobility_trip\(\$1\)'/);
});

test('offline transition still releases outstanding offers and redispatches affected trips',()=>{
  assert.match(route,/else if\(!online\)/);
  assert.match(route,/UPDATE mobility_trip_offers SET status='expired'.*WHERE captain_id=\$1 AND status='offered' AND EXISTS \(SELECT 1 FROM mobility_captain_presence p WHERE p.captain_id=\$1 AND p.is_online=false\) RETURNING trip_id/);
  assert.match(route,/for\(const offer of released\.rows\) await pool\.query\('SELECT dispatch_mobility_trip\(\$1\)'/);
});

test('presence is committed before dispatch work to avoid holding a presence lock while locking trips',()=>{
  assert.ok(route.indexOf('const q=await pool.query')>route.indexOf('const wasFresh='));
  assert.ok(route.indexOf('const q=await pool.query')<route.indexOf("if(online&&!wasFresh)"));
  assert.doesNotMatch(route,/FOR UPDATE|BEGIN|COMMIT|ROLLBACK/);
});
