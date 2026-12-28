'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const runner=fs.readFileSync(path.join(root,'scripts/migrate.js'),'utf8');
const sql=fs.readFileSync(path.join(root,'021_auth_verification_challenges.sql'),'utf8');

test('OTP challenge migration is ordered after the existing shipping migrations',()=>{
  assert.match(runner,/'020_partner_document_expiry\.sql',[\s\S]*'021_auth_verification_challenges\.sql'/);
});
test('OTP storage keeps hashes and bounded, single-use challenge state only',()=>{
  assert.match(sql,/code_hash char\(64\)/);
  assert.match(sql,/destination_hash char\(64\)/);
  assert.match(sql,/attempts BETWEEN 0 AND 10|attempts >= 0 AND attempts <= 10/);
  assert.match(sql,/max_attempts BETWEEN 1 AND 10/);
  assert.match(sql,/consumed_at timestamptz/);
  assert.match(sql,/invalidated_at timestamptz/);
  assert.match(sql,/expires_at timestamptz/);
  assert.doesNotMatch(sql,/\botp_code\b|\bplaintext_code\b/i);
});
test('OTP challenge purposes and channels are constrained',()=>{
  assert.match(sql,/password_recovery/);
  assert.match(sql,/channel IN \('sms','email'\)/);
  assert.match(sql,/delivery_status IN \('pending','sent','failed'\)/);
});
