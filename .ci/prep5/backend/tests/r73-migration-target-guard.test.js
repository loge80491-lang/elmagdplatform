'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const runner = path.join(__dirname, '..', 'scripts', 'migrate.js');

function run(extra = {}, { stubPg = false } = {}) {
  let shimDir;
  let shimPath;
  const env = {
    ...process.env,
    DATABASE_URL: 'postgresql://user:secret@staging.example:5432/elmagd_stage',
    PGSSLMODE: 'disable',
    ...extra
  };
  if (stubPg) {
    // Keep this guard test independent of whether npm installed the real pg package.
    // The shim proves the runner reached its driver-load boundary without opening a DB connection.
    shimDir = fs.mkdtempSync(path.join(os.tmpdir(), 'elmagd-migration-guard-'));
    shimPath = path.join(shimDir, 'pg-driver-boundary.js');
    fs.writeFileSync(shimPath, [
      "const Module = require('node:module');",
      'const originalLoad = Module._load;',
      "Module._load = function(request, parent, isMain) {",
      "  if (request === 'pg') throw new Error('MIGRATION_TEST_PG_DRIVER_REACHED');",
      '  return originalLoad.call(this, request, parent, isMain);',
      '};'
    ].join('\n'));
    env.NODE_OPTIONS = [env.NODE_OPTIONS, '--require=' + shimPath].filter(Boolean).join(' ');
  }
  try {
    return spawnSync(process.execPath, [runner], { encoding: 'utf8', env });
  } finally {
    if (shimDir) fs.rmSync(shimDir, { recursive: true, force: true });
  }
}

test('migration runner blocks when destination confirmation is missing before loading pg', () => {
  const result = run({ MIGRATION_CONFIRM_HOST: '', MIGRATION_CONFIRM_PORT: '', MIGRATION_CONFIRM_DATABASE: '' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Migration blocked/);
  assert.doesNotMatch(result.stderr, /Cannot find module 'pg'/);
  assert.doesNotMatch(result.stderr, /user:secret|password/i);
});

test('migration runner blocks a mismatched host confirmation', () => {
  const result = run({ MIGRATION_CONFIRM_HOST: 'production.example', MIGRATION_CONFIRM_PORT: '5432', MIGRATION_CONFIRM_DATABASE: 'elmagd_stage' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Migration blocked/);
});

test('migration runner blocks a mismatched database confirmation', () => {
  const result = run({ MIGRATION_CONFIRM_HOST: 'staging.example', MIGRATION_CONFIRM_PORT: '5432', MIGRATION_CONFIRM_DATABASE: 'production' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Migration blocked/);
});

test('migration runner accepts exact host and database identity before attempting the driver load', () => {
  const result = run({ MIGRATION_CONFIRM_HOST: 'STAGING.EXAMPLE', MIGRATION_CONFIRM_PORT: '5432', MIGRATION_CONFIRM_DATABASE: 'elmagd_stage', PGSSLMODE: 'require' }, { stubPg: true });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /MIGRATION_TEST_PG_DRIVER_REACHED/);
  assert.doesNotMatch(result.stderr, /Migration blocked/);
});

test('migration runner blocks a mismatched port confirmation', () => {
  const result = run({ MIGRATION_CONFIRM_HOST: 'staging.example', MIGRATION_CONFIRM_PORT: '6432', MIGRATION_CONFIRM_DATABASE: 'elmagd_stage' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Migration blocked/);
});

test('CI and Docker Compose confirm their own migration destination explicitly', () => {
  const fs = require('node:fs');
  const root = path.resolve(__dirname, '../..');
  const ci = fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');
  const compose = fs.readFileSync(path.join(root, 'docker-compose.yml'), 'utf8');
  for (const key of ['MIGRATION_CONFIRM_HOST', 'MIGRATION_CONFIRM_PORT', 'MIGRATION_CONFIRM_DATABASE']) {
    assert.match(ci, new RegExp(key));
    assert.match(compose, new RegExp(key));
  }
});

test('remote migration target blocks TLS-disabled connections before loading pg', () => {
  const result = run({ MIGRATION_CONFIRM_HOST: 'staging.example', MIGRATION_CONFIRM_PORT: '5432', MIGRATION_CONFIRM_DATABASE: 'elmagd_stage', PGSSLMODE: 'disable' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /PGSSLMODE=disable is allowed only for loopback PostgreSQL/);
  assert.doesNotMatch(result.stderr, /Cannot find module 'pg'/);
});

test('remote migration target accepts explicit trusted TLS modes before loading pg', () => {
  for (const mode of ['require', 'verify-full']) {
    const result = run({ MIGRATION_CONFIRM_HOST: 'staging.example', MIGRATION_CONFIRM_PORT: '5432', MIGRATION_CONFIRM_DATABASE: 'elmagd_stage', PGSSLMODE: mode }, { stubPg: true });
    assert.equal(result.status, 1, mode);
    assert.match(result.stderr, /MIGRATION_TEST_PG_DRIVER_REACHED/, mode);
    assert.doesNotMatch(result.stderr, /Migration blocked/, mode);
  }
});

test('local migration target may use TLS disabled for local development', () => {
  const result = run({
    DATABASE_URL: 'postgresql://user:secret@localhost:5432/elmagd_platform',
    PGSSLMODE: 'disable',
    MIGRATION_CONFIRM_HOST: 'localhost', MIGRATION_CONFIRM_PORT: '5432', MIGRATION_CONFIRM_DATABASE: 'elmagd_platform'
  }, { stubPg: true });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /MIGRATION_TEST_PG_DRIVER_REACHED/);
  assert.doesNotMatch(result.stderr, /Migration blocked/);
});

test('local migration target without PGSSLMODE follows the shared loopback policy', () => {
  const result = run({
    DATABASE_URL: 'postgresql://user:secret@localhost:5432/elmagd_platform',
    PGSSLMODE: '',
    MIGRATION_CONFIRM_HOST: 'localhost', MIGRATION_CONFIRM_PORT: '5432', MIGRATION_CONFIRM_DATABASE: 'elmagd_platform'
  }, { stubPg: true });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /MIGRATION_TEST_PG_DRIVER_REACHED/);
  assert.doesNotMatch(result.stderr, /Migration blocked/);
});
