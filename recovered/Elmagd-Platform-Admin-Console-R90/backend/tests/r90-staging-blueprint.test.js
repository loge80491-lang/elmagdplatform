'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..','..');
const yaml=fs.readFileSync(path.join(root,'render.staging.yaml'),'utf8');
const guide=fs.readFileSync(path.join(root,'R90_STAGING_PREPARATION.md'),'utf8');

test('staging blueprint is isolated and does not reference production resources',()=>{
  assert.match(yaml,/name: elmagd-platform-api-staging/);
  assert.match(yaml,/name: elmagd-platform-staging-db/);
  assert.match(yaml,/databaseName: elmagd_platform_staging/);
  assert.match(yaml,/property: connectionString/);
  assert.match(yaml,/autoDeploy: false/);
  assert.match(yaml,/value: require/);
  assert.doesNotMatch(yaml,/DATABASE_URL:\s*sync:\s*false/);
});

test('staging guide blocks provisioning until explicit approval and real DB validation',()=>{
  assert.match(guide,/No Render service or database has been created/);
  assert.match(guide,/explicitly authorizes/);
  assert.match(guide,/TEST_DATABASE_URL/);
  assert.match(guide,/rollback behavior/);
});
