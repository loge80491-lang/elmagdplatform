'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..','..');
const yaml=fs.readFileSync(path.join(root,'render.staging.yaml'),'utf8');
const guide=fs.readFileSync(path.join(root,'R90_STAGING_PREPARATION.md'),'utf8');

test('staging blueprint defines an isolated API service and keeps database credentials external',()=>{
  assert.ok(yaml.includes('name: elmagd-platform-api-staging'));
  assert.ok(yaml.includes('rootDir: recovered/Elmagd-Platform-Admin-Console-R90/backend'));
  assert.ok(yaml.includes('autoDeploy: false'));
  assert.ok(yaml.includes('key: DATABASE_URL\n        sync: false'));
  assert.ok(yaml.includes('key: JWT_SECRET\n        generateValue: true'));
  assert.ok(yaml.includes('key: PGSSLMODE\n        value: require'));
  assert.ok(yaml.includes('key: OSRM_BASE_URL\n        sync: false'));
  assert.ok(!yaml.includes('name: elmagd-platform-staging-db'));
  assert.ok(!yaml.includes('databaseName:'));
  assert.ok(guide.includes('does **not** define or create a PostgreSQL resource'));
});

test('staging guide blocks provisioning until billing review, explicit approval, and real DB validation',()=>{
  assert.ok(guide.includes('No Render service or database has been created'));
  assert.ok(guide.includes('requires explicit review and approval'));
  assert.ok(guide.includes('need_payment_info'));
  assert.ok(guide.includes('TEST_DATABASE_URL'));
  assert.ok(guide.includes('rollback behavior'));
  assert.ok(guide.includes('CAPTAIN_DOCUMENTS_ENABLED'));
  assert.ok(guide.includes('503 captain_documents_not_configured'));
});
