'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
test('pending captain portal exposes document upload instead of protected trip workspace',()=>{
 const portal=fs.readFileSync(path.join(root,'public/portal.js'),'utf8');
 assert.match(portal,/actor\.kind==='captain'&&actor\.state==='pending'/);
 assert.match(portal,/captainDocUpload/);
 assert.match(portal,/private_storage_upload_failed/);
 assert.match(portal,/v1\/captain\/documents\/mine/);
});
test('admin portal exposes captain document review and temporary preview actions',()=>{
 const admin=fs.readFileSync(path.join(root,'public/admin-live.js'),'utf8');
 const html=fs.readFileSync(path.join(root,'public/admin.html'),'utf8');
 assert.match(admin,/v1\/admin\/captain-documents\?state=submitted/);
 assert.match(admin,/data-captain-doc-review/);
 assert.match(admin,/data-captain-doc-preview/);
 assert.match(html,/id="captainDocuments"/);
});
