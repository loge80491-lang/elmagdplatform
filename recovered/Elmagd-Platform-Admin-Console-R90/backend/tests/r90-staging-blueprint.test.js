'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..','..');
const yaml=fs.readFileSync(path.join(root,'render.staging.yaml'),'utf8');
const guide=fs.readFileSync(path.join(root,'R90_STAGING_PREPARATION.md'),'utf8');

test('staging blueprint defines an isolated API service and keeps database credentials external',()=>{
  assert.match(yaml,/name: elmagd-platform-api-staging/);
  assert.match(yaml,/rootDir: recovered\\/Elmagd-Platform-Admin-Console-R90\\/backend/);
  assert.match(yaml,/autoDeploy: false/);
  assert.match(yaml,/key: DATABASE_URL\\s+sync: false/);
  assert.match(yaml,/key: JWT_SECRET\\s+generateValue: true/);
  assert.match(yaml,/key: PGSSLMODE\\s+value: require/);
  assert.match(yaml,/key: OSRM_BASE_URL\\s+sync: false/);
  assert.doesNotMatch(yaml,/name: elmagd-platform-staging-db/);
  assert.doesNotMatch(yaml,/databaseName:/);
  assert.match(guide,/does \\*\\*not\\*\\* define or create a PostgreSQL resource/);
});

test('staging guide blocks provisioning until billing review, explicit approval, and real DB validation',()=>{
  assert.match(guide,/No Render service or database has been created/);
  assert.match(guide,/requires explicit review and approval/);
  assert.match(guide,/need_payment_info/);
  assert.match(guide,/TEST_DATABASE_URL/);
  assert.match(guide,/rollback behavior/);
  assert.match(guide,/CAPTAIN_DOCUMENTS_ENABLED/);
  assert.match(guide,/503 captain_documents_not_configured/);
});
