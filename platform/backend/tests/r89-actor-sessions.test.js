'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const migration=fs.readFileSync(path.join(root,'022_actor_sessions.sql'),'utf8');
const runner=fs.readFileSync(path.join(root,'scripts/migrate.js'),'utf8');
const server=fs.readFileSync(path.join(root,'src/server.js'),'utf8');
const security=fs.readFileSync(path.join(root,'src/security.js'),'utf8');

test('device session migration is ordered after OTP challenge storage',()=>{
  assert.match(runner,/'021_auth_verification_challenges\.sql',[\s\S]*'022_actor_sessions\.sql'/);
});
test('session storage is actor-scoped, expiring and revocable',()=>{
  assert.match(migration,/actor_id uuid NOT NULL REFERENCES actors\(id\) ON DELETE CASCADE/);
  assert.match(migration,/device_label text NOT NULL/);
  assert.match(migration,/user_agent_hash char\(64\)/);
  assert.match(migration,/expires_at timestamptz NOT NULL/);
  assert.match(migration,/revoked_at timestamptz/);
});
test('JWTs carry a validated device session identifier',()=>{
  assert.match(security,/sid:sessionId/);
  assert.match(security,/typeof p\.sid!=='string'/);
});
test('authenticated API requests require a live session belonging to the actor',()=>{
  assert.match(server,/if\(\['carrier','courier'\]\.includes\(actor\.kind\)\)/);
  assert.match(server,/FROM actor_sessions WHERE id=\$1 AND actor_id=\$2 AND revoked_at IS NULL AND expires_at>now\(\)/);
});
test('login and registration issue stored device sessions',()=>{
  assert.equal((server.match(/createActorSession\(actor,req,b\.device_label\)/g)||[]).length,2);
});
test('users can list, revoke one of their own sessions and log out the current session',()=>{
  assert.match(server,/path==='\/v1\/auth\/sessions'/);
  assert.match(server,/path==='\/v1\/auth\/logout'/);
  assert.match(server,/actor_id=\$2 AND revoked_at IS NULL RETURNING id/);
});
test('password change revokes previous sessions before issuing a replacement',()=>{
  assert.match(server,/UPDATE actor_sessions SET revoked_at=now\(\) WHERE actor_id=\$1 AND revoked_at IS NULL/);
});

test('shipping PWA displays sessions and revokes selected devices through the API',()=>{
  const app=fs.readFileSync(path.join(root,'public','shipping-app','app.js'),'utf8');
  const html=fs.readFileSync(path.join(root,'public','shipping-app','index.html'),'utf8');
  assert.match(app,/api\('\/v1\/auth\/sessions'\)/);
  assert.match(app,/data-session-revoke/);
  assert.match(app,/api\('\/v1\/auth\/logout'/);
  assert.match(html,/id="sessionPanel"/);
});

test('legacy mobility/customer tokens without a device session remain verifiable',()=>{
  const crypto=require('node:crypto');
  const b64=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
  const now=Math.floor(Date.now()/1000);
  const input=b64({alg:'HS256',typ:'JWT'})+'.'+b64({iss:'elmagd-platform',aud:'elmagd-api',sub:'legacy-captain',kind:'captain',ver:0,iat:now,exp:now+300});
  const secret='shipping-session-test-secret-at-least-32';
  const signature=crypto.createHmac('sha256',secret).update(input).digest('base64url');
  const {verifyToken}=require('../src/security');
  assert.equal(verifyToken(input+'.'+signature,secret).sub,'legacy-captain');
});
