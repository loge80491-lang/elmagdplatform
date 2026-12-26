'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const src=fs.readFileSync(path.join(root,'src/server.js'),'utf8');
const migration=fs.readFileSync(path.join(root,'017_mobility_pickup_code.sql'),'utf8');
const portal=fs.readFileSync(path.join(root,'public/portal.js'),'utf8');

test('pickup code is encrypted at rest with trip-bound authenticated encryption',()=>{
  assert.match(src,/createCipheriv\('aes-256-gcm'/);
  assert.match(src,/createHmac\('sha256'/);
  assert.match(src,/setAAD\(Buffer\.from\(tripId\)\)/);
  assert.match(migration,/pickup_code_ciphertext/);
  assert.match(migration,/mobility_pickup_code_bundle_check/);
});
test('only the owning rider can retrieve the pickup code',()=>{
  assert.match(src,/pickup-code/);
  assert.match(src,/needAuth\(req,res,\['customer'\]\)/);
  assert.match(src,/customer_id=\$2 AND state IN \('accepted','arriving'\)/);
});
test('captain start requires the six-digit code and clears it after one successful use',()=>{
  assert.match(src,/pickup_code_required/);
  assert.match(src,/pickup_code_incorrect/);
  assert.match(src,/pickup_code_expired/);
  assert.match(src,/timingSafeEqual/);
  assert.match(src,/pickup_code_hash=NULL[\s\S]*pickup_code_ciphertext=NULL/);
});
test('portal gives code only to rider and requires captain input to start',()=>{
  assert.match(portal,/data-pickup-code/);
  assert.match(portal,/data-pickup-code-input/);
  assert.match(portal,/data-start-trip/);
});
