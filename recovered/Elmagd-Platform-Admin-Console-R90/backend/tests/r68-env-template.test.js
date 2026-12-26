'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
test('environment template exists and documents required runtime keys without real secrets', () => {
  const env = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
  for (const key of ['DATABASE_URL', 'JWT_SECRET', 'PGSSLMODE', 'PORT', 'ADMIN_EMAIL', 'ADMIN_PASSWORD', 'ADMIN_DISPLAY_NAME', 'MIGRATION_CONFIRM_HOST', 'MIGRATION_CONFIRM_PORT', 'MIGRATION_CONFIRM_DATABASE']) {
    assert.match(env, new RegExp(`^${key}=`, 'm'), `missing ${key}`);
  }
  assert.match(env, /CHANGE_ME|REPLACE_WITH/);
  assert.match(env, /^DATABASE_URL=postgresql:\/\/elmagd:CHANGE_ME@localhost:/m);
});
test('current release manifest and release check require the environment template', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'RELEASE_MANIFEST.json'), 'utf8'));
  assert.equal(manifest.release, 'R90');
  assert.equal(manifest.artifact, 'Elmagd-Platform-Admin-Console-R90.zip');
  const script = fs.readFileSync(path.join(root, 'backend/scripts/release-check.sh'), 'utf8');
  assert.match(script, /\.env\.example/);
});
