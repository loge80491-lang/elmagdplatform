'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const source=fs.readFileSync(path.join(__dirname,'..','src','server.js'),'utf8');

test('mobility pricing mutation and its audit event commit or roll back together',()=>{
  const start=source.indexOf("if(method==='POST'&&path==='/v1/admin/mobility/pricing')");
  const end=source.indexOf("if(method==='GET'&&path==='/v1/mobility/geocode')",start);
  assert.ok(start>=0&&end>start,'admin mobility pricing mutation route must exist');
  const route=source.slice(start,end);
  assert.match(route,/needAuth\(req,res,\['admin'\]\)/);
  assert.match(route,/invalid_mobility_fare_settings/);
  assert.match(route,/withTransaction\(async c=>/);
  assert.match(route,/await c\.query\(\x60INSERT INTO mobility_fare_settings/);
  assert.match(route,/await c\.query\(\x60INSERT INTO service_events/);
  assert.match(route,/mobility\.pricing_updated/);
  assert.doesNotMatch(route,/await pool\.query\(\x60INSERT INTO service_events/);
  assert.match(route,/return json\(res,200,\{settings\}\)/);
});
