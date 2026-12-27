'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'..');
const server=fs.readFileSync(path.join(root,'src','server.js'),'utf8');
const admin=fs.readFileSync(path.join(root,'public','admin-live.js'),'utf8');
const html=fs.readFileSync(path.join(root,'public','admin.html'),'utf8');

test('admin project state UI exposes only transitions accepted by the API',()=>{
  const start=server.indexOf('const projectState=path.match(');
  const end=server.indexOf("if(method==='GET'&&path==='/v1/notifications')",start);
  assert.ok(start>=0&&end>start,'admin project state route must exist');
  const route=server.slice(start,end);
  assert.match(route,/needAuth\(req,res,\['admin'\]\)/);
  assert.match(route,/requested' AND \$2 IN \('under_review','cancelled'\)/);
  assert.match(route,/under_review' AND \$2 IN \('quoted','approved','cancelled'\)/);
  assert.match(route,/quoted' AND \$2 IN \('approved','cancelled'\)/);
  assert.match(route,/approved' AND \$2 IN \('in_progress','cancelled'\)/);
  assert.match(route,/in_progress' AND \$2 IN \('completed','cancelled'\)/);
  const ui=admin.slice(admin.indexOf("const transitions={"),admin.indexOf(";$('openTrips')",admin.indexOf("const transitions={")));
  assert.match(ui,/requested:\['under_review','cancelled'\]/);
  assert.match(ui,/under_review:\['quoted','approved','cancelled'\]/);
  assert.match(ui,/quoted:\['approved','cancelled'\]/);
  assert.match(ui,/approved:\['in_progress','cancelled'\]/);
  assert.match(ui,/in_progress:\['completed','cancelled'\]/);
  assert.match(admin,/data-project-update/);
  assert.match(admin,/\/v1\/admin\/projects\/\$\{encodeURIComponent\(projectUpdate\.dataset\.projectUpdate\)\}\/state/);
});

test('admin incident state updates are admin-only, bounded, and audited',()=>{
  const start=server.indexOf('const incidentState=path.match(');
  const end=server.indexOf('const cashReceived=',start);
  assert.ok(start>=0&&end>start,'admin incident state route must exist');
  const route=server.slice(start,end);
  assert.match(route,/needAuth\(req,res,\['admin'\]\)/);
  assert.match(route,/\['acknowledged','resolved'\]/);
  assert.match(route,/WHERE id=\$1 AND state IN \('open','acknowledged'\)/);
  assert.match(route,/trip\.incident_state_changed/);
  assert.match(admin,/\/v1\/admin\/mobility\/incidents\/\$\{encodeURIComponent\(incidentUpdate\.dataset\.incidentId\)\}\/state/);
});

test('captain document review controls match protected API routes and disabled-storage behavior',()=>{
  const previewStart=server.indexOf('const captainDocumentPreview=path.match(');
  const reviewStart=server.indexOf('const captainDocumentReview=path.match(');
  assert.ok(previewStart>=0&&reviewStart>previewStart,'captain document admin routes must exist');
  const preview=server.slice(previewStart,reviewStart);
  const review=server.slice(reviewStart,server.indexOf('const cashReceived=',reviewStart)>reviewStart?server.indexOf('const cashReceived=',reviewStart):reviewStart+5000);
  assert.match(preview,/needAuth\(req,res,\['admin'\]\)/);
  assert.match(preview,/requireCaptainDocuments\(res\)/);
  assert.match(preview,/presignGet/);
  assert.match(review,/needAuth\(req,res,\['admin'\]\)/);
  assert.match(review,/requireCaptainDocuments\(res\)/);
  assert.match(review,/\['verified','rejected'\]/);
  assert.match(review,/document_type IN \('identity_document','vehicle_document'\)/);
  assert.match(admin,/data-captain-doc-preview/);
  assert.match(admin,/data-captain-doc-review/);
  assert.match(admin,/\/v1\/admin\/captain-documents\//);
  assert.match(admin,/مراجعة المستندات غير مفعلة/);
  assert.match(html,/id="captainDocuments"/);
});

test('admin approval UI does not offer direct approval for captains',()=>{
  assert.match(admin,/const isCaptain=x\.kind==='captain'/);
  assert.match(admin,/isCaptain\?'':\`<button class="primary" data-approve-actor=/);
  const start=server.indexOf('const actorApproval=path.match(');
  const end=server.indexOf('const storeApproval=',start);
  assert.ok(start>=0&&end>start,'partner approval route must exist');
  const route=server.slice(start,end);
  assert.match(route,/needAuth\(req,res,\['admin'\]\)/);
  assert.match(route,/kind==='captain'/);
  assert.match(route,/captain_document_verification_not_available/);
});
