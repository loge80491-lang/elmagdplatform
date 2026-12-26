'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createDocumentStorage,loadConfig,matchesFileSignature,MAX_BYTES}=require('../src/document-storage');
const env={DOCUMENT_STORAGE_ENDPOINT:'https://objects.example.test',DOCUMENT_STORAGE_REGION:'auto',DOCUMENT_STORAGE_BUCKET:'private-docs',DOCUMENT_STORAGE_ACCESS_KEY_ID:'test-access',DOCUMENT_STORAGE_SECRET_ACCESS_KEY:'test-secret-not-real',DOCUMENT_UPLOAD_URL_TTL_SECONDS:'120',DOCUMENT_ENCRYPTION:'AES256'};
const key='123e4567-e89b-42d3-a456-426614174000/identity_document/123e4567-e89b-42d3-a456-426614174001';
test('storage config fails closed without credentials and rejects insecure endpoints',()=>{assert.throws(()=>loadConfig({}),e=>e.status===503);assert.throws(()=>loadConfig({...env,DOCUMENT_STORAGE_ENDPOINT:'http://objects.example.test'}),e=>e.status===503);assert.throws(()=>loadConfig({...env,DOCUMENT_UPLOAD_URL_TTL_SECONDS:'999'}),e=>e.status===503);});
test('upload signing restricts MIME types and size',()=>{const s=createDocumentStorage(env,async()=>{throw Error('unexpected');});assert.throws(()=>s.presignPut(key,'text/plain',10),e=>e.status===400);assert.throws(()=>s.presignPut(key,'image/png',MAX_BYTES+1),e=>e.status===400);});
test('presigned upload is HTTPS, short-lived, key-bound and encryption-bound',()=>{const s=createDocumentStorage(env,async()=>{throw Error('unexpected');}),v=s.presignPut(key,'image/png',1024),u=new URL(v.url);assert.equal(u.protocol,'https:');assert.equal(v.expiresIn,120);assert.equal(v.headers['content-type'],'image/png');assert.equal(v.headers['x-amz-server-side-encryption'],'AES256');assert.ok(u.searchParams.has('X-Amz-Signature'));assert.match(u.pathname,/private-docs/);});
test('preview links expire after 60 seconds',()=>{const s=createDocumentStorage(env,async()=>{throw Error('unexpected');});assert.equal(s.presignGet(key).expiresIn,60);});
test('signature sniffing rejects MIME spoofing',()=>{assert.equal(matchesFileSignature('application/pdf',Buffer.from('%PDF-1.7')),true);assert.equal(matchesFileSignature('application/pdf',Buffer.from('<html>')),false);assert.equal(matchesFileSignature('image/jpeg',Buffer.from([255,216,255])),true);assert.equal(matchesFileSignature('image/png',Buffer.from([137,80,78,71,13,10,26,10])),true);assert.equal(matchesFileSignature('text/plain',Buffer.from('hello')),false);});
test('storage HEAD and prefix failures fail closed',async()=>{const s=createDocumentStorage(env,async()=>({ok:false,status:403,headers:{get:()=>null}}));await assert.rejects(()=>s.headObject(key),e=>e.status===503);await assert.rejects(()=>s.readPrefix(key),e=>e.status===503);});

test('presigned POST policy caps the complete multipart request; API verifies exact file size after upload',()=>{
 const storage=createDocumentStorage(env,async()=>{throw new Error('not called');});
 const result=storage.presignPost(key,'application/pdf',4096);
 const policy=JSON.parse(Buffer.from(result.fields.policy,'base64').toString('utf8'));
 assert.equal(result.method,'POST');
 // S3 content-length-range applies to the entire multipart HTTP body, not just the file part.
 assert.deepEqual(policy.conditions.find(x=>Array.isArray(x)&&x[0]==='content-length-range'),['content-length-range',1,MAX_BYTES+64*1024]);
 assert.equal(result.fields.key,key);
 assert.equal(result.fields['Content-Type'],'application/pdf');
 assert.ok(result.fields['x-amz-signature']);
 assert.equal(result.contentLengthRange.min,1);
 assert.equal(result.contentLengthRange.max,MAX_BYTES+64*1024);
});

test('object reads stop streaming as soon as bytes exceed the verified object size',async()=>{
 let calls=0;
 const fetchImpl=async(_url,options)=>{
  calls++;
  if(options.method==='HEAD')return {ok:true,status:200,headers:{get:name=>name==='content-length'?'8':name==='content-type'?'application/pdf':null}};
  const body=new ReadableStream({start(controller){controller.enqueue(new Uint8Array(9));controller.close();}});
  return {ok:true,status:200,headers:{get:name=>name==='content-length'?'9':null},body};
 };
 const storage=createDocumentStorage(env,fetchImpl);
 await assert.rejects(()=>storage.readObject(key,8),e=>e.status===400&&e.message==='document_size_mismatch');
 assert.equal(calls,2);
});
