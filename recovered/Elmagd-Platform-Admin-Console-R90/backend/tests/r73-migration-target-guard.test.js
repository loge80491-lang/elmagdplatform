'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const runner = path.join(__dirname, '..', 'scripts', 'migrate.js');
const blockPg = path.join(__dirname, 'fixtures', 'block-pg-driver.js');
const testNodeOptions = `${process.env.NODE_OPTIONS ? process.env.NODE_OPTIONS + ' ' : ''}--require=${blockPg}`;

function run(extra = {}) {
  return spawnSync(process.execPath, [runner], {
    encoding: 'utf8',
    env: {
      ...process.env,
      NODE_OPTIONS: testNodeOptions,
      DATABASE_URL: 'postgresql://user:secret@staging.example:5432/elmagd_stage',
      PGSSLMODE: 'disable',
      ...extra
    }
  });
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
  const result = run({ MIGRATION_CONFIRM_HOST: 'STAGING.EXAMPLE', MIGRATION_CONFIRM_PORT: '5432', MIGRATION_CONFIRM_DATABASE: 'elmagd_stage', PGSSLMODE: 'require' });
  assert.match(result.stderr, /Cannot find module 'pg'/);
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
    const result = run({ MIGRATION_CONFIRM_HOST: 'staging.example', MIGRATION_CONFIRM_PORT: '5432', MIGRATION_CONFIRM_DATABASE: 'elmagd_stage', PGSSLMODE: mode });
    assert.match(result.stderr, /Cannot find module 'pg'/, mode);
    assert.doesNotMatch(result.stderr, /Migration blocked/, mode);
  }
});

test('local migration target may use TLS disabled for local development', () => {
  const result = spawnSync(process.execPath, [runner], { encoding: 'utf8', env: {
    ...process.env,
    NODE_OPTIONS: testNodeOptions,
    DATABASE_URL: 'postgresql://user:secret@localhost:5432/elmagd_platform',
    PGSSLMODE: 'disable',
    MIGRATION_CONFIRM_HOST: 'localhost', MIGRATION_CONFIRM_PORT: '5432', MIGRATION_CONFIRM_DATABASE: 'elmagd_platform'
  }});
  assert.match(result.stderr, /Cannot find module 'pg'/);
  assert.doesNotMatch(result.stderr, /Migration blocked/);
});

test('local migration target without PGSSLMODE follows the shared loopback policy', () => {
  const result = spawnSync(process.execPath, [runner], { encoding: 'utf8', env: {
    ...process.env,
    NODE_OPTIONS: testNodeOptions,
    DATABASE_URL: 'postgresql://user:secret@localhost:5432/elmagd_platform',
    PGSSLMODE: '',
    MIGRATION_CONFIRM_HOST: 'localhost', MIGRATION_CONFIRM_PORT: '5432', MIGRATION_CONFIRM_DATABASE: 'elmagd_platform'
  }});
  assert.match(result.stderr, /Cannot find module 'pg'/);
  assert.doesNotMatch(result.stderr, /Migration blocked/);
});
