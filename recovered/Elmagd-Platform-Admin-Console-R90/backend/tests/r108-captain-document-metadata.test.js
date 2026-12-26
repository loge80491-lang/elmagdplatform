'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');

test('R108 private captain document metadata migration is registered and bounded',()=>{
  const migrate=fs.readFileSync(path.join(root,'scripts/migrate.js'),'utf8');
  const sql=fs.readFileSync(path.join(root,'020_captain_documents.sql'),'utf8');
  assert.ok(migrate.includes("'020_captain_documents.sql'"));
  for(const field of ['applicant_actor_id','document_type','object_key','expected_content_type','byte_size','checksum_sha256','reviewer_actor_id','rejection_reason']) assert.ok(sql.includes(field));
  assert.match(sql,/byte_size <= 10485760/);
  assert.match(sql,/state IN \('upload_pending','submitted','verified','rejected'\)/);
  assert.match(sql,/CREATE UNIQUE INDEX partner_documents_one_open_type_idx/);
  assert.doesNotMatch(sql,/document_bytes|identity_number|public_url|signed_url/i);
});
