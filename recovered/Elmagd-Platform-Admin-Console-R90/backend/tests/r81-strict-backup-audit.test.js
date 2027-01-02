'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..', '..');
test('R81 documents strict empty backup audit behavior', () => {
  const script = fs.readFileSync(path.join(root, 'ops', 'audit-backups.sh'), 'utf8');
  const notes = fs.readFileSync(path.join(root, 'R81_RELEASE_NOTES.md'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'RELEASE_MANIFEST.json'), 'utf8'));
  assert.match(script, /--strict-empty/);
  assert.match(script, /exit 3/);
  assert.match(notes, /scheduled monitoring/);
  assert.equal(manifest.release, 'R90');
  assert.equal(manifest.release_notes, 'R90_RELEASE_NOTES.md');
  assert.equal(manifest.production_status, 'not_deployed');
});
