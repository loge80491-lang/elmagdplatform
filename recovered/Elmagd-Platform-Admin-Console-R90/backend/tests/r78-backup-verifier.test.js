'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..', '..');
const verifier = path.join(root, 'ops', 'verify-backup.sh');

function fixture(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elmagd-backup-check-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  const backup = path.join(dir, 'sample.dump');
  fs.writeFileSync(backup, 'fake-postgres-custom-archive');
  const digest = crypto.createHash('sha256').update(fs.readFileSync(backup)).digest('hex');
  fs.writeFileSync(`${backup}.sha256`, `${digest}  sample.dump\n`);
  const log = path.join(dir, 'docker.log');
  const docker = path.join(bin, 'docker');
  fs.writeFileSync(docker, '#!/bin/sh\nprintf "called\\n" >> "$DOCKER_LOG"\ncat >/dev/null\nexit "${DOCKER_EXIT:-0}"\n');
  fs.chmodSync(docker, 0o755);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { dir, backup, log, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, DOCKER_LOG: log, ...(options.env || {}) } };
}

function run(f) {
  return spawnSync('bash', [verifier, f.backup], { encoding: 'utf8', env: f.env });
}

test('backup verifier accepts a valid checksum and validates archive through pg_restore --list', (t) => {
  const f = fixture(t);
  const result = run(f);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /verified/);
  assert.equal(fs.readFileSync(f.log, 'utf8').trim(), 'called');
});

test('backup verifier rejects a checksum mismatch before invoking Docker', (t) => {
  const f = fixture(t);
  fs.appendFileSync(f.backup, 'tampered');
  const result = run(f);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /checksum verification failed/);
  assert.equal(fs.existsSync(f.log), false);
});

test('backup verifier rejects a missing checksum sidecar before invoking Docker', (t) => {
  const f = fixture(t);
  fs.unlinkSync(`${f.backup}.sha256`);
  const result = run(f);
  assert.notEqual(result.status, 0);
  assert.equal(fs.existsSync(f.log), false);
});

test('backup verifier fails closed when PostgreSQL archive inspection fails', (t) => {
  const f = fixture(t, { env: { DOCKER_EXIT: '9' } });
  const result = run(f);
  assert.equal(result.status, 9);
  assert.equal(fs.readFileSync(f.log, 'utf8').trim(), 'called');
});
