'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {enforceRateLimit, getClientAddress} = require('../src/rate-limit');
const root = path.join(__dirname, '..', '..');
const server = fs.readFileSync(path.join(root, 'backend/src/server.js'), 'utf8');
const runner = fs.readFileSync(path.join(root, 'backend/scripts/migrate.js'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'backend/013_shared_rate_limits.sql'), 'utf8');

function harness({count = 1, retryAfter = 60, fail = false} = {}) {
  const calls = [];
  const pool = {query: async (sql, params) => {
    calls.push({sql, params});
    if (fail) throw new Error('database unavailable');
    return {rows: [{request_count: count, retry_after: retryAfter}]};
  }};
  const headers = {};
  const responses = [];
  const res = {setHeader: (k, v) => {headers[k] = v;}};
  const json = (_res, status, body) => responses.push({status, body});
  const req = {socket: {remoteAddress: '203.0.113.7'}};
  return {pool, req, res, json, calls, headers, responses};
}

test('protected API routes await the shared limiter', () => {
  assert.match(server, /await enforceRateLimit\(req,res,'login',10/);
  assert.match(server, /await enforceRateLimit\(req,res,'register',5/);
  assert.match(server, /await enforceRateLimit\(req,res,'public_tracking',60/);
  assert.match(server, /await enforceRateLimit\(req,res,'captain_location',20/);
});

test('PostgreSQL upsert is atomic and migration is registered', () => {
  assert.match(migration, /PRIMARY KEY \(scope, client_key\)/);
  assert.match(migration, /api_rate_limits_expires_at_idx/);
  assert.match(runner, /013_shared_rate_limits\.sql/);
  const h = harness();
  return enforceRateLimit(h, 'login', 10, 900000).then(() => {
    assert.match(h.calls[0].sql, /ON CONFLICT\(scope, client_key\) DO UPDATE/);
    assert.match(h.calls[0].sql, /request_count = CASE WHEN/);
    assert.equal(h.calls[0].params[0], 'login');
    assert.match(h.calls[0].params[1], /^[0-9a-f]{64}$/);
    assert.equal(h.calls[0].params.includes('203.0.113.7'), false);
  });
});

test('requests over the configured limit receive 429 and retry-after', async () => {
  const h = harness({count: 11, retryAfter: 42});
  const allowed = await enforceRateLimit(h, 'login', 10, 900000);
  assert.equal(allowed, false);
  assert.equal(h.headers['retry-after'], '42');
  assert.deepEqual(h.responses, [{status: 429, body: {error: 'rate_limited'}}]);
});

test('limiter store failures fail closed with 503', async () => {
  const h = harness({fail: true});
  const allowed = await enforceRateLimit(h, 'login', 10, 900000);
  assert.equal(allowed, false);
  assert.deepEqual(h.responses, [{status: 503, body: {error: 'rate_limit_unavailable'}}]);
});


test('forwarded headers cannot change the rate-limit client key', () => {
  const req = {socket: {remoteAddress: '10.0.0.8'}, headers: {'x-forwarded-for': '198.51.100.10, 203.0.113.20'}};
  assert.equal(getClientAddress(req), '10.0.0.8');
});

test('a syntactically valid spoofed forwarded address is ignored', async () => {
  const keys = [];
  const pool = {query: async (_sql, params) => { keys.push(params[1]); return {rows: [{request_count: 1, retry_after: 60}]}; }};
  const makeReq = ip => ({socket: {remoteAddress: '10.0.0.8'}, headers: {'x-forwarded-for': ip}});
  const h = request => enforceRateLimit({pool, req: request, res: {setHeader() {}}, json() {}}, 'login', 10, 60000);
  await h(makeReq('198.51.100.10'));
  await h(makeReq('198.51.100.11'));
  assert.equal(keys[0], keys[1]);
});
