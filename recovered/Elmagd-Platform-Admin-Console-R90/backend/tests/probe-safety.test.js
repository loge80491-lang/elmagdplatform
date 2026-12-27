'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const path = require('node:path');

const scripts = path.resolve(__dirname, '..', 'scripts');
function run(script, overrides = {}) {
  const env = {...process.env};
  for (const key of [
    'LOAD_TEST_BASE_URL', 'LOAD_TEST_WORKERS', 'LOAD_TEST_SECONDS',
    'ALLOW_STAGING_LOAD_TEST', 'CONFIRM_DISPOSABLE_STAGING',
    'MOBILITY_TEST_BASE_URL', 'ALLOW_STAGING_RACE_TEST',
    'CONFIRM_FIXTURE_WILL_BE_CONSUMED', 'RACE_TRIP_ID',
    'CAPTAIN_A_TOKEN', 'CAPTAIN_B_TOKEN'
  ]) delete env[key];
  Object.assign(env, overrides);
  return spawnSync(process.execPath, [path.join(scripts, script)], {
    encoding: 'utf8',
    env,
    timeout: 5000
  });
}

test('health probe blocks production host before sending requests', () => {
  const result = run('health-load-probe.js', {LOAD_TEST_BASE_URL: 'https://elmagdeg.com'});
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Production elmagdeg\.com hosts are blocked/);
});

test('health probe requires explicit opt-in for remote staging', () => {
  const result = run('health-load-probe.js', {LOAD_TEST_BASE_URL: 'https://staging.example.invalid'});
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Remote target blocked/);
});

test('health probe enforces worker and duration bounds locally', () => {
  const workers = run('health-load-probe.js', {LOAD_TEST_WORKERS: '26'});
  assert.equal(workers.status, 2);
  assert.match(workers.stderr, /Worker limit exceeded/);
  const duration = run('health-load-probe.js', {LOAD_TEST_SECONDS: '121'});
  assert.equal(duration.status, 2);
  assert.match(duration.stderr, /Duration limit exceeded/);
});

test('acceptance race probe blocks production host', () => {
  const result = run('mobility-acceptance-race.js', {MOBILITY_TEST_BASE_URL: 'https://api.elmagdeg.com'});
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Production elmagdeg\.com hosts are blocked/);
});

test('acceptance race probe requires disposable-fixture acknowledgement', () => {
  const result = run('mobility-acceptance-race.js', {RACE_TRIP_ID: '00000000-0000-4000-8000-000000000001', CAPTAIN_A_TOKEN: 'test-a', CAPTAIN_B_TOKEN: 'test-b'});
  assert.equal(result.status, 2);
  assert.match(result.stderr, /consumes its pre-seeded trip fixture/);
});


const {spawn} = require('node:child_process');
const http = require('node:http');
function runAsync(script, overrides = {}) {
  const env = {...process.env};
  for (const key of [
    'LOAD_TEST_BASE_URL', 'LOAD_TEST_WORKERS', 'LOAD_TEST_SECONDS',
    'ALLOW_STAGING_LOAD_TEST', 'CONFIRM_DISPOSABLE_STAGING',
    'MOBILITY_TEST_BASE_URL', 'ALLOW_STAGING_RACE_TEST',
    'CONFIRM_FIXTURE_WILL_BE_CONSUMED', 'RACE_TRIP_ID',
    'CAPTAIN_A_TOKEN', 'CAPTAIN_B_TOKEN'
  ]) delete env[key];
  Object.assign(env, overrides);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(scripts, script)], {env});
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('probe process timed out')); }, 5000);
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', status => { clearTimeout(timer); resolve({status, stdout, stderr}); });
  });
}
function redirectServer() {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(req.url);
    res.writeHead(302, {location: '/redirect-target'});
    res.end();
  });
  return {server, seen};
}

test('health probe refuses HTTP redirects instead of following them', async t => {
  const {server, seen} = redirectServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const address = server.address();
  const result = await runAsync('health-load-probe.js', {
    LOAD_TEST_BASE_URL: 'http://127.0.0.1:' + address.port,
    LOAD_TEST_WORKERS: '1',
    LOAD_TEST_SECONDS: '1'
  });
  assert.equal(result.status, 1);
  assert.ok(seen.length > 0);
  assert.equal(seen.includes('/redirect-target'), false);
});

test('acceptance race probe refuses HTTP redirects', async t => {
  const {server, seen} = redirectServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const address = server.address();
  const result = await runAsync('mobility-acceptance-race.js', {
    MOBILITY_TEST_BASE_URL: 'http://127.0.0.1:' + address.port,
    RACE_TRIP_ID: '00000000-0000-4000-8000-000000000001',
    CAPTAIN_A_TOKEN: 'disposable-test-token-a',
    CAPTAIN_B_TOKEN: 'disposable-test-token-b',
    CONFIRM_FIXTURE_WILL_BE_CONSUMED: 'YES'
  });
  assert.equal(result.status, 2);
  assert.equal(seen.length, 2);
  assert.equal(seen.includes('/redirect-target'), false);
});
