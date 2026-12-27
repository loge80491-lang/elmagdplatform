'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..', '..');
const backup = fs.readFileSync(path.join(root, 'ops/backup.sh'), 'utf8');
const restore = fs.readFileSync(path.join(root, 'ops/restore.sh'), 'utf8');
const verifier = fs.readFileSync(path.join(root, 'ops/verify-backup.sh'), 'utf8');

test('backup validates a temporary archive before publishing it', () => {
  assert.match(backup, /mktemp/);
  assert.match(backup, /pg_dump .* > "\$tmp"/);
  assert.match(backup, /pg_restore --list < "\$tmp"/);
  assert.ok(backup.indexOf('pg_restore --list') < backup.indexOf('mv "$tmp" "$final"'));
  assert.match(backup, /trap cleanup EXIT/);
});

test('backup checksum references final archive name and is published first', () => {
  assert.match(backup, /sha256sum "\$tmp" \| awk -v name="\$\(basename "\$final"\)"/);
  assert.ok(backup.includes("{print $1 \"  \" name}"));
  const checksumPublish = backup.indexOf('mv "$tmp_sum" "$final.sha256"');
  const dumpPublish = backup.indexOf('mv "$tmp" "$final"');
  assert.ok(checksumPublish >= 0 && dumpPublish > checksumPublish);
});

test('restore requires checksum and validates archive before stopping API', () => {
  assert.match(verifier, /Required checksum file is missing/);
  assert.match(verifier, /sha256sum < \"\$snapshot\"/);
  assert.match(verifier, /sidecar_name.*backup_name/);
  assert.match(verifier, /pg_restore --list < "\$snapshot"/);
  assert.ok(restore.indexOf('verify-backup.sh') < restore.indexOf('docker compose stop api'));
});

test('restore attempts to restart API if restore fails after stop', () => {
  assert.match(restore, /trap cleanup_restore EXIT/);
  assert.match(restore, /if \[\[ "\$api_stopped" -eq 1 \]\]/);
  assert.match(restore, /docker compose up -d api/);
});

test('restore consumes the same private snapshot whose checksum and archive were verified', () => {
  assert.match(restore, /restore_snapshot=\"\$\(mktemp/);
  assert.match(restore, /actual_digest=.*sha256sum < \"\$restore_snapshot\"/);
  assert.match(restore, /verify-backup\.sh.*\"\$restore_snapshot\"/);
  assert.match(restore, /pg_restore .*< \"\$restore_snapshot\"/);
  assert.doesNotMatch(restore, /cat \"\$file\" \| docker compose exec/);
  assert.match(restore, /cleanup_restore\(\)/);
});

test('verified restore snapshot is made read-only before archive inspection', () => {
  assert.ok(restore.indexOf('chmod 400 "$restore_snapshot"') > restore.indexOf('printf'));
  assert.ok(restore.indexOf('chmod 400 "$restore_snapshot"') < restore.indexOf('verify-backup.sh'));
});
