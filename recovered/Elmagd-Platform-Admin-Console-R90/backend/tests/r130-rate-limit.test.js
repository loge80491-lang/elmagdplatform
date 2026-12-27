'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {enforceRateLimit, getClientAddress} = require('../src/rate-limit');

function harness(row, error) {
  const calls = [];
  const headers = {};
  const replies = [];
  const pool = {
    async query(sql, params) {
      calls.push({sql, params});
      if (error) throw error;
      return {rows: row ? [row] : []};
    }
  };
  const req = {
    socket: {remoteAddress: '203.0.113.17'},
    headers: {'x-forwarded-for': '198.51.100.99'}
  };
  const res = {setHeader(name, value) { headers[name] = value; }};
  const json = (_res, status, body) => replies.push({status, body});
  return {pool, req, res, json, calls, headers, replies};
}

test('client identity uses the TCP peer and ignores spoofable forwarded headers', () => {
  const {req} = harness({request_count: 1, retry_after: 60});
  assert.equal(getClientAddress(req), '203.0.113.17');
});

test('rate-limit storage uses a one-way address hash and a shared fixed-window upsert', async () => {
  const h = harness({request_count: 1, retry_after: 900});
  const allowed = await enforceRateLimit(h, 'login', 10, 15 * 60 * 1000);
  assert.equal(allowed, true);
  assert.equal(h.replies.length, 0);
  assert.equal(h.calls.length, 1);
  const [scope, key, windowMs] = h.calls[0].params;
  assert.equal(scope, 'login');
  assert.equal(key, crypto.createHash('sha256').update('login\0' + '203.0.113.17').digest('hex'));
  assert.match(key, /^[a-f0-9]{64}$/);
  assert.equal(key.includes('203.0.113.17'), false);
  assert.equal(windowMs, 900000);
  assert.match(h.calls[0].sql, /ON CONFLICT\(scope, client_key\) DO UPDATE/);
  assert.match(h.calls[0].sql, /expires_at <= now\(\)/);
});

test('requests above the configured limit return 429 and Retry-After', async () => {
  const h = harness({request_count: 11, retry_after: 37});
  const allowed = await enforceRateLimit(h, 'login', 10, 900000);
  assert.equal(allowed, false);
  assert.deepEqual(h.replies, [{status: 429, body: {error: 'rate_limited'}}]);
  assert.equal(h.headers['retry-after'], '37');
});

test('missing limiter storage results fail closed with 503', async () => {
  const h = harness(null);
  const allowed = await enforceRateLimit(h, 'login', 10, 900000);
  assert.equal(allowed, false);
  assert.deepEqual(h.replies, [{status: 503, body: {error: 'rate_limit_unavailable'}}]);
});

test('database errors fail closed instead of allowing protected requests', async () => {
  const h = harness(null, new Error('database unavailable'));
  const allowed = await enforceRateLimit(h, 'login', 10, 900000);
  assert.equal(allowed, false);
  assert.deepEqual(h.replies, [{status: 503, body: {error: 'rate_limit_unavailable'}}]);
});
