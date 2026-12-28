'use strict';

const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const path = require('node:path');

const port=Number(process.env.SHIPPING_AUTH_TEST_PORT || 18765);
const base=`http://127.0.0.1:${port}`;
const child=spawn(process.execPath,[path.join(__dirname,'..','src','server.js')],{
  env:{...process.env,PORT:String(port),SESSION_TOKEN_PEPPER:'ci-shipping-session-pepper-32-characters-minimum',PGSSLMODE:'disable'},
  stdio:['ignore','pipe','pipe']
});
let output='';
child.stdout.on('data',chunk=>output+=chunk.toString());
child.stderr.on('data',chunk=>output+=chunk.toString());

async function waitReady() {
  for(let i=0;i<50;i++) {
    if(child.exitCode!==null) throw new Error(`Shipping API exited early: ${output}`);
    try {
      const response=await fetch(base+'/healthz');
      if(response.status===200) return;
    } catch (_) {}
    await new Promise(resolve=>setTimeout(resolve,200));
  }
  throw new Error(`Shipping API did not become ready: ${output}`);
}
async function request(route,method='GET',body,token) {
  const headers={};
  if(body) headers['content-type']='application/json';
  if(token) headers.authorization=`Bearer ${token}`;
  const response=await fetch(base+route,{method,headers,body:body?JSON.stringify(body):undefined});
  return {status:response.status,body:await response.json()};
}
async function main() {
  try {
    await waitReady();
    const phone=`+201000${String(process.pid).slice(-6).padStart(6,'0')}`;
    const password='Shipping-Test-Password-2026!';
    const registered=await request('/v1/auth/register','POST',{
      role:'courier',displayName:'Test Courier',phoneE164:phone,password,deviceLabel:'CI test'
    });
    assert.equal(registered.status,201);
    assert.equal(registered.body.operator.status,'pending');
    assert.ok(registered.body.session.token);
    const token=registered.body.session.token;

    const duplicate=await request('/v1/auth/register','POST',{
      role:'courier',displayName:'Test Courier',phoneE164:phone,password
    });
    assert.equal(duplicate.status,409);

    const login=await request('/v1/auth/login','POST',{identifier:phone,password});
    assert.equal(login.status,200);
    assert.ok(login.body.session.token);

    const me=await request('/v1/auth/me','GET',undefined,token);
    assert.equal(me.status,200);
    assert.equal(me.body.operator.role,'courier');
    assert.equal(me.body.operator.status,'pending');

    const logout=await request('/v1/auth/logout','POST',{},token);
    assert.equal(logout.status,200);
    const afterLogout=await request('/v1/auth/me','GET',undefined,token);
    assert.equal(afterLogout.status,401);

    const badPassword=await request('/v1/auth/login','POST',{identifier:phone,password:'wrong-password'});
    assert.equal(badPassword.status,401);
    console.log('Shipping auth integration passed: registration, duplicate protection, login, me, logout revocation, invalid password.');
  } finally {
    child.kill('SIGTERM');
    await new Promise(resolve=>child.once('exit',resolve));
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
