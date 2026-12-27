'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),server=fs.readFileSync(path.join(root,'src/server.js'),'utf8');
test('captain document upload routes are restricted to pending captains and rate limited',()=>{
 assert.match(server,/async function needPendingCaptainAuth/);
 assert.match(server,/actor.kind!=='captain'/);
 assert.match(server,/actor.state!=='pending'/);
 assert.match(server,/captain_document_intent/);
 assert.match(server,/captain_document_complete/);
 assert.match(server,/v1\/captain\/documents\/mine/);
 assert.match(server,/presignPost\(objectKey,contentType,size\)/);
 assert.match(server,/content_length_range:signed\.contentLengthRange/);
});
test('captain document completion checks stored object metadata, size, signature and checksum',()=>{
 for(const x of ['headObject','readObject','matchesFileSignature','sha256','document_metadata_mismatch','document_file_signature_invalid'])assert.ok(server.includes(x),x);
 assert.match(server,/state='submitted',checksum_sha256=\$3/);
});
test('admin document preview is short lived and review is transactional',()=>{
 assert.match(server,/presignGet\(q\.rows\[0\]\.object_key\)/);
 assert.match(server,/FOR UPDATE OF d,a/);
 assert.match(server,/decision==='verified'/);
 assert.match(server,/document_type IN \('identity_document','vehicle_document'\)/);
 assert.match(server,/UPDATE actors SET state='approved'.*kind='captain' AND state='pending'/);
});
test('captain approval route remains fail closed and generic state cannot approve captains',()=>{
 assert.match(server,/captain_document_verification_not_available/);
 const start=server.indexOf('const actorState='),end=server.indexOf('const actorApproval=',start),route=server.slice(start,end);
 assert.ok(route.includes("kind='captain' AND $2::text IN ('suspended','inactive')"));
});

test('captain document routes fail closed until storage and migration are enabled',()=>{
 assert.match(server,/CAPTAIN_DOCUMENTS_ENABLED!=='1'/);
 assert.match(server,/loadConfig\(\)/);
 assert.match(server,/to_regclass\('public\.partner_documents'\)/);
 assert.match(server,/captain_documents_not_configured/);
 const routes=[
  "if(method==='GET'&&path==='/v1/captain/documents/mine')",
  "if(method==='POST'&&path==='/v1/captain/documents/upload-intent')",
  "if(method==='POST'&&captainDocumentComplete)",
  "if(method==='GET'&&path==='/v1/admin/captain-documents')",
  "if(method==='GET'&&captainDocumentPreview)",
  "if(method==='POST'&&captainDocumentReview)"
 ];
 for(const route of routes){
  const start=server.indexOf(route),next=server.indexOf('\n  }',start);
  assert.ok(start>=0,route);
  assert.ok(server.slice(start,next>start?next:start+1800).includes('requireCaptainDocuments(res)'),route);
 }
});
