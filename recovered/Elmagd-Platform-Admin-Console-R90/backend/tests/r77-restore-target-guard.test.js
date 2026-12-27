'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const restore = fs.readFileSync(path.join(root, 'ops', 'restore.sh'), 'utf8');
const verifier = fs.readFileSync(path.join(root, 'ops', 'verify-backup.sh'), 'utf8');

test('restore requires explicit host, port and database confirmations', () => {
  assert.match(restore, /CONFIRM_RESTORE_HOST:\?/);
  assert.match(restore, /CONFIRM_RESTORE_PORT:\?/);
  assert.match(restore, /CONFIRM_RESTORE_DATABASE:\?/);
});

test('restore rejects a mismatched target before checksum verification and API stop', () => {
  const guard = restore.indexOf('Restore target confirmation does not match');
  const verify = restore.indexOf('verify-backup.sh');
  const stopApi = restore.indexOf('docker compose stop api');
  assert.ok(guard >= 0, 'target mismatch guard exists');
  assert.ok(verify > guard, 'backup preflight follows target guard');
  assert.ok(stopApi > verify, 'API stop follows backup preflight');
  assert.match(restore, /CONFIRM_RESTORE_HOST" != "db"/);
  assert.match(restore, /CONFIRM_RESTORE_PORT" != "5432"/);
  assert.match(restore, /CONFIRM_RESTORE_DATABASE" != "elmagd"/);
});

test('restore uses the shared non-destructive backup verifier', () => {
  assert.match(restore, /verify-backup\.sh/);
  assert.match(verifier, /sha256sum < \"\$snapshot\"/);
  assert.match(verifier, /sidecar_name.*backup_name/);
  assert.match(verifier, /pg_restore --list/);
  assert.doesNotMatch(verifier, /pg_restore .*--clean/);
});

test('restore never reopens the original archive after preflight; it restores the verified snapshot',()=>{
  assert.match(restore,/restore_snapshot=\"\$\(mktemp/);
  assert.match(restore,/cp -- \"\$file\" \"\$restore_snapshot\"/);
  assert.match(restore,/actual_digest=.*sha256sum < \"\$restore_snapshot\"/);
  assert.match(restore,/pg_restore .*< \"\$restore_snapshot\"/);
  assert.doesNotMatch(restore,/cat \"\$file\" \| docker compose exec/);
});
