'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.join(__dirname, '..', '..');
const sourceScript = path.join(root, 'ops', 'audit-backups.sh');
function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r82-audit-'));
  const ops = path.join(dir, 'ops');
  const backups = path.join(dir, 'backup files');
  fs.mkdirSync(ops);
  fs.mkdirSync(backups);
  fs.copyFileSync(sourceScript, path.join(ops, 'audit-backups.sh'));
  fs.writeFileSync(path.join(ops, 'verify-backup.sh'), '#!/usr/bin/env bash\nexit 0\n', { mode: 0o755 });
  fs.writeFileSync(path.join(backups, 'elmagd-test.dump'), 'fixture');
  return { dir, ops, backups, script: path.join(ops, 'audit-backups.sh') };
}
function run(script, args) { return spawnSync('bash', [script, ...args], { encoding: 'utf8' }); }
test('R82 accepts --strict-empty before or after a directory containing spaces', () => {
  const f = fixture();
  try {
    for (const args of [['--strict-empty', f.backups], [f.backups, '--strict-empty']]) {
      const result = run(f.script, args);
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /verified=1 failed=0 total=1/);
    }
  } finally { fs.rmSync(f.dir, { recursive: true, force: true }); }
});
test('R82 rejects duplicate flags, unknown options and multiple directories', () => {
  const f = fixture();
  try {
    assert.equal(run(f.script, ['--strict-empty', '--strict-empty']).status, 2);
    assert.equal(run(f.script, ['--mystery']).status, 2);
    assert.equal(run(f.script, [f.backups, f.backups]).status, 2);
  } finally { fs.rmSync(f.dir, { recursive: true, force: true }); }
});
test('R82 preserves strict-empty exit code when no archive exists regardless of flag position', () => {
  const f = fixture();
  try {
    fs.unlinkSync(path.join(f.backups, 'elmagd-test.dump'));
    for (const args of [['--strict-empty', f.backups], [f.backups, '--strict-empty']]) {
      assert.equal(run(f.script, args).status, 3);
    }
  } finally { fs.rmSync(f.dir, { recursive: true, force: true }); }
});
test('R82 release metadata and notes identify the CLI argument hardening', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'RELEASE_MANIFEST.json'), 'utf8'));
  assert.equal(manifest.release, 'R90');
  assert.equal(manifest.release_notes, 'R90_RELEASE_NOTES.md');
  assert.match(fs.readFileSync(path.join(root, 'R82_RELEASE_NOTES.md'), 'utf8'), /either before or after/i);
});
