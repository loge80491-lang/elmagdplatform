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

function fixture(t, dockerBody = 'cat > "$DOCKER_CAPTURE"\n') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elmagd-r83-snapshot-'));
  const backup = path.join(dir, 'elmagd-test.dump');
  const bytes = 'the exact approved archive bytes';
  fs.writeFileSync(backup, bytes);
  const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  fs.writeFileSync(`${backup}.sha256`, `${digest}  ${path.basename(backup)}\n`);
  const bin = path.join(dir, 'bin'); fs.mkdirSync(bin);
  const capture = path.join(dir, 'docker-input');
  const tempDir = path.join(dir, 'tmp'); fs.mkdirSync(tempDir);
  const docker = path.join(bin, 'docker');
  fs.writeFileSync(docker, `#!/bin/sh\n${dockerBody}\n`); fs.chmodSync(docker, 0o755);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { dir, backup, bytes, capture, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, DOCKER_CAPTURE: capture, TMPDIR: tempDir } };
}

test('R83 sends the checksum-verified snapshot to PostgreSQL inspection even if the source changes', (t) => {
  const f = fixture(t, 'printf altered > "$BACKUP_SOURCE"\ncat > "$DOCKER_CAPTURE"');
  f.env.BACKUP_SOURCE = f.backup;
  const result = spawnSync('bash', [verifier, f.backup], { encoding: 'utf8', env: f.env });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.readFileSync(f.backup, 'utf8'), 'altered');
  assert.equal(fs.readFileSync(f.capture, 'utf8'), f.bytes);
  assert.deepEqual(fs.readdirSync(f.env.TMPDIR), [], 'temporary snapshot is cleaned up');
});

test('R83 rejects a checksum mismatch without invoking Docker', (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.backup, 'tampered bytes');
  const result = spawnSync('bash', [verifier, f.backup], { encoding: 'utf8', env: f.env });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /checksum verification failed/);
  assert.equal(fs.existsSync(f.capture), false);
});

test('R83 documents immutable snapshot verification and updates release metadata', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'RELEASE_MANIFEST.json'), 'utf8'));
  assert.equal(manifest.release, 'R90');
  assert.equal(manifest.release_notes, 'R90_RELEASE_NOTES.md');
  assert.match(fs.readFileSync(path.join(root, 'ops', 'verify-backup.sh'), 'utf8'), /pg_restore --list < "\$snapshot"/);
  assert.match(fs.readFileSync(path.join(root, 'R83_RELEASE_NOTES.md'), 'utf8'), /same snapshot/i);
});
