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

function fixture(t, sidecarFactory) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elmagd-r79-checksum-'));
  const backup = path.join(dir, 'chosen.dump');
  const other = path.join(dir, 'other.dump');
  fs.writeFileSync(backup, 'selected archive bytes');
  fs.writeFileSync(other, 'different file bytes');
  const digest = crypto.createHash('sha256').update(fs.readFileSync(backup)).digest('hex');
  fs.writeFileSync(`${backup}.sha256`, sidecarFactory({ digest, backupName: path.basename(backup), otherName: path.basename(other) }));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  const dockerLog = path.join(dir, 'docker.log');
  const docker = path.join(bin, 'docker');
  fs.writeFileSync(docker, '#!/bin/sh\nprintf "called\\n" >> "$DOCKER_LOG"\ncat >/dev/null\n');
  fs.chmodSync(docker, 0o755);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { backup, dockerLog, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, DOCKER_LOG: dockerLog } };
}
function run(f) { return spawnSync('bash', [verifier, f.backup], { encoding: 'utf8', env: f.env }); }

test('verifier rejects a sidecar naming a different file before Docker', (t) => {
  const f = fixture(t, ({ digest, otherName }) => `${digest}  ${otherName}\n`);
  const result = run(f);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /filename does not match/);
  assert.equal(fs.existsSync(f.dockerLog), false);
});

test('verifier rejects multiple checksum entries before Docker', (t) => {
  const f = fixture(t, ({ digest, backupName, otherName }) => `${digest}  ${backupName}\n${digest}  ${otherName}\n`);
  const result = run(f);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /exactly one SHA-256 entry/);
  assert.equal(fs.existsSync(f.dockerLog), false);
});

test('verifier rejects a valid-looking digest for altered backup bytes before Docker', (t) => {
  const f = fixture(t, ({ digest, backupName }) => `${'0'.repeat(64)}  ${backupName}\n`);
  const result = run(f);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /checksum verification failed/);
  assert.equal(fs.existsSync(f.dockerLog), false);
});

test('verifier accepts one exact checksum entry for the selected archive', (t) => {
  const f = fixture(t, ({ digest, backupName }) => `${digest}  ${backupName}\n`);
  const result = run(f);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /verified/);
  assert.equal(fs.readFileSync(f.dockerLog, 'utf8').trim(), 'called');
});
