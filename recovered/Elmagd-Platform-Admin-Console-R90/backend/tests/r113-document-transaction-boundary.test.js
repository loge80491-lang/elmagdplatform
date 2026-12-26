'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const server=fs.readFileSync(path.join(__dirname,'..','src','server.js'),'utf8');

test('captain document object-store network reads happen before the database transaction',()=>{
  const start=server.indexOf('const captainDocumentComplete=path.match(');
  const end=server.indexOf("if(method==='GET'&&path==='/v1/admin/captain-documents')",start);
  assert.ok(start>=0&&end>start,'captain document completion route exists');
  const route=server.slice(start,end);
  const head=route.indexOf('await storage.headObject(doc.object_key)');
  const read=route.indexOf('await storage.readObject(doc.object_key)');
  const tx=route.indexOf('const result=await withTransaction(async c=>');
  assert.ok(head>=0&&read>head&&tx>read,'HEAD and GET finish before transaction begins');
  const transaction=route.slice(tx);
  assert.equal(transaction.includes('headObject('),false);
  assert.equal(transaction.includes('readObject('),false);
  assert.match(transaction,/FOR UPDATE/);
  assert.match(transaction,/document_state_changed/);
});

test('submitted captain documents are copied to a server-only immutable key',()=>{
  const start=server.indexOf('const captainDocumentComplete=path.match(');
  const end=server.indexOf("if(method==='GET'&&path==='/v1/admin/captain-documents')",start);
  const route=server.slice(start,end);
  const finalize=route.indexOf('await storage.putObject(finalizedKey,doc.expected_content_type,file.bytes)');
  const tx=route.indexOf('result=await withTransaction(async c=>');
  assert.ok(finalize>=0&&tx>finalize,'immutable object is written before database submission');
  assert.match(route,/const finalizedKey=a\.sub\+'\/'\+doc\.document_type\+'\/'\+crypto\.randomUUID\(\)/);
  assert.match(route,/SET object_key=\$4,state='submitted'/);
  assert.match(route,/await storage\.deleteObject\(doc\.object_key\)/);
  assert.ok(route.indexOf('await storage.deleteObject(doc.object_key)')>tx,'temporary upload key is retired after submission');
});
