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
    env: {...process.env, DATABASE_URL: '', ENABLE_CAPTAIN_DOCUMENT_MIGRATION: '', CAPTAIN_DOCUMENT_STORAGE_READY: ''},
    encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /read-only; no database connection opened/);
  assert.match(result.stdout, /schema\.sql/);
  assert.match(result.stdout, /014_mobility_captain_presence\.sql/);
  assert.match(result.stdout, /016_mobility_route_fares\.sql/);
  assert.match(result.stdout, /017_mobility_pickup_code\.sql/);
  assert.match(result.stdout, /018_mobility_cash_ratings\.sql/);
  assert.match(result.stdout, /019_mobility_cancellation_incidents\.sql/);
  assert.match(result.stdout, /021_mobility_accept_lock_order\.sql/);
  assert.match(result.stdout, /022_mobility_accept_requires_online_captain\.sql/);
  assert.match(result.stdout, /023_mobility_accept_requires_fresh_presence\.sql/);
  assert.match(result.stdout, /024_mobility_accept_serializes_captain_assignments\.sql/);
  assert.match(result.stdout, /025_mobility_admin_suspension_guard\.sql/);
  assert.doesNotMatch(result.stdout, /020_captain_documents\.sql/);
  assert.match(result.stdout, /Total: 24 migrations\. No changes were made\./);
});

test('captain document migration is excluded by default and requires verified storage opt-in', () => {
  const defaultPlan = spawnSync(process.execPath, ['scripts/migrate.js', '--plan'], {
    cwd: path.join(root, 'backend'),
    env: {...process.env, DATABASE_URL: '', ENABLE_CAPTAIN_DOCUMENT_MIGRATION: '', CAPTAIN_DOCUMENT_STORAGE_READY: ''},
    encoding: 'utf8'
  });
  assert.equal(defaultPlan.status, 0, defaultPlan.stderr);
  assert.doesNotMatch(defaultPlan.stdout, /020_captain_documents\.sql/);

  const blocked = spawnSync(process.execPath, ['scripts/migrate.js', '--plan'], {
    cwd: path.join(root, 'backend'),
    env: {...process.env, DATABASE_URL: '', ENABLE_CAPTAIN_DOCUMENT_MIGRATION: '1', CAPTAIN_DOCUMENT_STORAGE_READY: ''},
    encoding: 'utf8'
  });
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /captain document storage must be provisioned and verified/);

  const enabled = spawnSync(process.execPath, ['scripts/migrate.js', '--plan'], {
    cwd: path.join(root, 'backend'),
    env: {...process.env, DATABASE_URL: '', ENABLE_CAPTAIN_DOCUMENT_MIGRATION: '1', CAPTAIN_DOCUMENT_STORAGE_READY: 'YES'},
    encoding: 'utf8'
  });
  assert.equal(enabled.status, 0, enabled.stderr);
  assert.match(enabled.stdout, /020_captain_documents\.sql/);
  assert.match(enabled.stdout, /Total: 25 migrations\. No changes were made\./);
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
  assert.equal(manifest.release, 'R90');
  assert.equal(manifest.artifact, 'Elmagd-Platform-Admin-Console-R90.zip');
  assert.equal(manifest.release_notes, 'R90_RELEASE_NOTES.md');
});
