'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');

test('migration plan runs without DATABASE_URL and does not connect to PostgreSQL', () => {
  const result = spawnSync(process.execPath, ['scripts/migrate.js', '--plan'], {
    cwd: path.join(root, 'backend'),
    env: {...process.env, DATABASE_URL: ''},
    encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /read-only; no database connection opened/);
  assert.match(result.stdout, /schema\.sql/);
  assert.match(result.stdout, /013_shared_rate_limits\.sql/);
  assert.match(result.stdout, /Total: 13 migrations\. No changes were made\./);
});

test('migration planning is exposed as an npm script and documented as read-only', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'backend/package.json'), 'utf8'));
  assert.equal(pkg.scripts['migrate:plan'], 'node scripts/migrate.js --plan');
  const guide = fs.readFileSync(path.join(root, 'backend/MIGRATION_OPERATIONS.md'), 'utf8');
  assert.match(guide, /does not require `DATABASE_URL`/);
  assert.match(guide, /restorable database backup/);
});

test('current release manifest retains migration planning to the release notes', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'RELEASE_MANIFEST.json'), 'utf8'));
  assert.equal(manifest.release, 'R88');
  assert.equal(manifest.artifact, 'Elmagd-Platform-Admin-Console-R88.zip');
  assert.equal(manifest.release_notes, 'R88_RELEASE_NOTES.md');
});
