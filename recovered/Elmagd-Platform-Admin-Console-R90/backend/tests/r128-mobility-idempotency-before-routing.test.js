'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const source=fs.readFileSync(path.join(__dirname,'..','src','server.js'),'utf8');
const start=source.indexOf("if(method==='POST' && path==='/v1/mobility/trips')");
const end=source.indexOf("if(method==='GET' && path==='/v1/mobility/trips/available')",start);
const route=source.slice(start,end);

test('mobility trip idempotency is validated and replayed before calling the routing provider',()=>{
  assert.ok(start>=0&&end>start,'mobility trip creation route must exist');
  const keyValidation=route.indexOf("typeof idempotencyKey!=='string'||idempotencyKey.length<8||idempotencyKey.length>200");
  const priorLookup=route.indexOf("SELECT request_hash,response_body FROM idempotency_keys WHERE actor_id=$1 AND idempotency_key=$2");
  const routeQuote=route.indexOf('mobilityRouteQuote(b.pickup,b.destination)');
  assert.ok(keyValidation>=0&&priorLookup>keyValidation,'validate the idempotency key and inspect prior results first');
  assert.ok(routeQuote>priorLookup,'routing provider must not be called before replay lookup');
  assert.ok(route.indexOf("if(prior.rows[0].request_hash!==requestHash)")>priorLookup);
  assert.ok(route.indexOf("if(prior.rows[0].response_body)return json(res,201,{trip:prior.rows[0].response_body})")>priorLookup);
  assert.ok(route.indexOf("return json(res,409,{error:'request_in_progress'})")>priorLookup);
  assert.ok(route.indexOf("withIdempotency(c,a.sub,idempotencyKey,b,async()=>")>routeQuote,'first-time requests retain the transactional idempotency claim');
});

test('idempotency payload conflicts are rejected before any route-provider request',()=>{
  const conflict=route.indexOf("return json(res,409,{error:'idempotency_payload_conflict'})");
  const quote=route.indexOf('mobilityRouteQuote(b.pickup,b.destination)');
  assert.ok(conflict>=0&&quote>conflict);
});
