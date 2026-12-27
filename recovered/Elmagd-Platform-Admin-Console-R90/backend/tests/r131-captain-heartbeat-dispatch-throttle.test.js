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
  assert.match(route,/WHERE captain_id=\$1 FOR UPDATE/);
  assert.match(route,/const wasFresh=Boolean\(prior\.rows\[0\]\?\.fresh\)/);
  assert.match(route,/if\(online&&!wasFresh\)/);
  assert.ok(route.indexOf("if(online&&!wasFresh)")<route.indexOf("SELECT dispatch_expired_mobility_offers()"));
  assert.ok(route.indexOf("if(online&&!wasFresh)")<route.indexOf("SELECT id FROM mobility_trips WHERE captain_id IS NULL AND state='requested'"));
  assert.match(route,/for\(const trip of pending\.rows\) await client\.query\('SELECT dispatch_mobility_trip\(\$1\)'/);
});

test('offline transition still releases outstanding offers and redispatches affected trips',()=>{
  assert.match(route,/else if\(!online\)/);
  assert.match(route,/UPDATE mobility_trip_offers SET status='expired'.*WHERE captain_id=\$1 AND status='offered' RETURNING trip_id/);
  assert.match(route,/for\(const offer of released\.rows\) await client\.query\('SELECT dispatch_mobility_trip\(\$1\)'/);
});

test('presence transition and its dispatch work share a transaction with rollback and release',()=>{
  assert.ok(route.indexOf("await client.query('BEGIN')")>=0);
  assert.ok(route.indexOf("await client.query('COMMIT')")>route.indexOf("if(online&&!wasFresh)"));
  assert.ok(route.indexOf("await client.query('ROLLBACK')")>route.indexOf("await client.query('COMMIT')"));
  assert.ok(route.indexOf("client.release()")>route.indexOf("await client.query('ROLLBACK')"));
});
