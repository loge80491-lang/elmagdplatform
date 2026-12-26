'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const root = path.join(__dirname, '..', '..');
const audit = path.join(root, 'ops', 'audit-backups.sh');
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elmagd-r80-audit-'));
  const backups = path.join(dir, 'backups'); const bin = path.join(dir, 'bin');
  fs.mkdirSync(backups); fs.mkdirSync(bin);
  const log = path.join(dir, 'docker.log');
  const docker = path.join(bin, 'docker');
  fs.writeFileSync(docker, '#!/bin/sh\nprintf "called\\n" >> "$DOCKER_LOG"\ncat >/dev/null\nexit "${DOCKER_EXIT:-0}"\n');
  fs.chmodSync(docker, 0o755);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { backups, log, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, DOCKER_LOG: log } };
}
function addArchive(dir, name, bytes, sidecar = true) {
  const file = path.join(dir, name); fs.writeFileSync(file, bytes);
  if (sidecar) { const digest = crypto.createHash('sha256').update(bytes).digest('hex'); fs.writeFileSync(`${file}.sha256`, `${digest}  ${name}\n`); }
  return file;
}
function run(f, args = []) { return spawnSync('bash', [audit, ...args, f.backups], { encoding: 'utf8', env: f.env }); }
test('backup audit reports an empty directory without invoking Docker', (t) => {
  const f = fixture(t); const r = run(f);
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /No backup archives found/); assert.equal(fs.existsSync(f.log), false);
});
test('backup audit verifies every archive and reports totals', (t) => {
  const f = fixture(t); addArchive(f.backups, 'elmagd-one.dump', 'one'); addArchive(f.backups, 'elmagd-two.dump', 'two');
  const r = run(f); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /verified=2 failed=0 total=2/);
  assert.equal(fs.readFileSync(f.log, 'utf8').trim().split('\n').length, 2);
});
test('backup audit fails overall when any archive has no checksum sidecar', (t) => {
  const f = fixture(t); addArchive(f.backups, 'elmagd-good.dump', 'good'); addArchive(f.backups, 'elmagd-bad.dump', 'bad', false);
  const r = run(f); assert.equal(r.status, 1); assert.match(r.stderr, /INVALID BACKUP/); assert.match(r.stdout, /verified=1 failed=1 total=2/);
});
test('backup audit fails closed when PostgreSQL archive inspection fails', (t) => {
  const f = fixture(t); addArchive(f.backups, 'elmagd-one.dump', 'one'); f.env.DOCKER_EXIT = '8';
  const r = run(f); assert.equal(r.status, 1); assert.match(r.stderr, /INVALID BACKUP/);
});

test('strict empty audit fails when no backup exists', (t) => {
  const f = fixture(t); const r = run(f, ['--strict-empty']);
  assert.equal(r.status, 3); assert.match(r.stderr, /at least one verified backup is required/);
  assert.equal(fs.existsSync(f.log), false);
});
test('strict empty audit still passes when a verified backup exists', (t) => {
  const f = fixture(t); addArchive(f.backups, 'elmagd-one.dump', 'one');
  const r = run(f, ['--strict-empty']); assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /verified=1 failed=0 total=1/);
});
