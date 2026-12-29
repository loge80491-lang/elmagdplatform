'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { digest, safeEqualHex, issueChallenge, verifyChallenge } = require('../src/auth-challenges');
const pepper = 'shipping-auth-test-pepper-32-bytes-minimum';

test('OTP hashes are keyed and compared without accepting malformed digests', () => {
  const hash = digest('123456', pepper);
  assert.equal(hash, digest('123456', pepper));
  assert.notEqual(hash, digest('123456', pepper + '-different'));
  assert.equal(safeEqualHex(hash, hash), true);
  assert.equal(safeEqualHex(hash, 'bad'), false);
});

test('OTP issuance refuses to run without an explicitly configured delivery adapter', async () => {
  await assert.rejects(issueChallenge({ pool: {}, purpose: 'login', channel: 'sms', destination: '+201000000000', pepper }), error => error.status === 503 && error.message === 'auth_challenge_delivery_not_configured');
});

test('OTP issuance validates purpose, channel and bounded expiry before touching storage', async () => {
  let touched = false;
  const pool = { connect: async () => { touched = true; throw new Error('unexpected_db_access'); } };
  await assert.rejects(issueChallenge({ pool, purpose: 'unknown', channel: 'sms', destination: 'x', pepper, delivery: { send: async () => {} } }), error => error.status === 400);
  assert.equal(touched, false);
});

test('OTP verification rejects malformed codes before opening a database connection', async () => {
  let touched = false;
  const result = await verifyChallenge({ pool: { connect: async () => { touched = true; } }, challengeId: 'challenge-id', code: '12x456', purpose: 'login', channel: 'sms', destination: '+201000000000', pepper });
  assert.deepEqual(result, { valid: false, reason: 'invalid_code' });
  assert.equal(touched, false);
});

test('OTP verification locks a challenge, consumes a valid code once and commits', async () => {
  const code = '042731';
  const calls = [];
  const client = { query: async (sql, params) => {
    calls.push({ sql, params });
    if (sql.startsWith('SELECT id,code_hash')) return { rowCount: 1, rows: [{ id: 'challenge-id', code_hash: digest(code, pepper), attempts: 0, max_attempts: 5 }] };
    return { rowCount: 1, rows: [] };
  }, release: () => { calls.push({ sql: 'RELEASE' }); } };
  const result = await verifyChallenge({ pool: { connect: async () => client }, challengeId: 'challenge-id', code, purpose: 'login', channel: 'sms', destination: '+201000000000', pepper });
  assert.deepEqual(result, { valid: true });
  assert.ok(calls.some(x => x.sql === 'BEGIN'));
  assert.ok(calls.some(x => x.sql.includes('FOR UPDATE')));
  assert.ok(calls.some(x => x.sql.includes('SET consumed_at=now()')));
  assert.ok(calls.some(x => x.sql === 'COMMIT'));
});


test('OTP issuance stores only keyed hashes, invalidates the previous challenge and never persists plaintext', async () => {
  const calls=[]; let sent;
  const client={query:async(sql,params)=>{calls.push({sql,params});if(sql.includes('RETURNING id'))return {rows:[{id:'new-challenge'}]};return {rows:[]};},release(){}};
  const pool={connect:async()=>client,query:async(sql,params)=>{calls.push({sql,params});return {rowCount:1,rows:[]};}};
  const result=await issueChallenge({pool,purpose:'login',channel:'sms',destination:'+201000000000',pepper,delivery:{send:async message=>{sent=message;}}});
  assert.equal(result.challenge_id,'new-challenge');
  assert.equal(result.expires_in_seconds,300);
  assert.match(sent.code,/^\d{6}$/);
  assert.ok(calls.some(x=>x.sql.includes('invalidated_at=now()')));
  assert.ok(calls.some(x=>x.sql.includes('pg_advisory_xact_lock')));
  const insert=calls.find(x=>x.sql.includes('INSERT INTO auth_verification_challenges'));
  assert.ok(insert);
  assert.notEqual(insert.params[4],sent.code);
  assert.notEqual(insert.params[3],sent.destination);
  assert.equal(calls.at(-1).params[0],'new-challenge');
});

test('OTP delivery failure invalidates the challenge and does not return a usable challenge', async () => {
  const calls=[]; const client={query:async(sql,params)=>{calls.push({sql,params});return sql.includes('RETURNING id')?{rows:[{id:'failed-challenge'}]}:{rows:[]};},release(){}};
  const pool={connect:async()=>client,query:async(sql,params)=>{calls.push({sql,params});return {rowCount:1,rows:[]};}};
  await assert.rejects(issueChallenge({pool,purpose:'registration',channel:'email',destination:'person@example.test',pepper,delivery:{send:async()=>{throw new Error('provider_error');}}}),error=>error.status===503);
  assert.ok(calls.some(x=>x.sql.includes("delivery_status='failed', invalidated_at=now()")));
});

test('OTP wrong attempts are counted and the fifth failure invalidates the challenge', async () => {
  const calls=[]; const client={query:async(sql,params)=>{calls.push({sql,params});if(sql.startsWith('SELECT id,code_hash'))return {rowCount:1,rows:[{id:'challenge-id',code_hash:digest('042731',pepper),attempts:4,max_attempts:5}]};return {rowCount:1,rows:[]};},release(){}};
  const result=await verifyChallenge({pool:{connect:async()=>client},challengeId:'challenge-id',code:'999999',purpose:'login',channel:'sms',destination:'+201000000000',pepper});
  assert.deepEqual(result,{valid:false,reason:'attempt_limit'});
  assert.ok(calls.some(x=>x.sql.includes('attempts=$2')&&x.params[1]===5));
});

test('OTP challenge configuration rejects weak pepper and invalid expiry bounds', async () => {
  await assert.rejects(issueChallenge({pool:{},purpose:'login',channel:'sms',destination:'+201000000000',pepper:'short',delivery:{send:async()=>{}}}),error=>error.status===503);
  await assert.rejects(issueChallenge({pool:{},purpose:'login',channel:'sms',destination:'+201000000000',pepper,delivery:{send:async()=>{}},ttlSeconds:30}),error=>error.status===400);
});


test('OTP issuance fails closed when delivery succeeds but the challenge cannot be activated', async () => {
  const calls=[];
  const client={query:async(sql,params)=>{calls.push({sql,params});return sql.includes('RETURNING id')?{rows:[{id:'stale-challenge'}]}:{rows:[]};},release(){}};
  const pool={connect:async()=>client,query:async(sql,params)=>{calls.push({sql,params});if(sql.includes("SET delivery_status='sent'"))return {rowCount:0,rows:[]};return {rowCount:1,rows:[]};}};
  await assert.rejects(issueChallenge({pool,purpose:'login',channel:'sms',destination:'+201000000000',pepper,delivery:{send:async()=>{}}}),error=>error.status===503&&error.message==='auth_challenge_delivery_failed');
  assert.ok(calls.some(x=>x.sql.includes("delivery_status='failed', invalidated_at=now()")));
});
