'use strict';

const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const path = require('node:path');
const {Client} = require('pg');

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
      role:'carrier',displayName:'Test Courier',phoneE164:phone,password,deviceLabel:'CI test'
    });
    assert.equal(registered.status,201);
    assert.equal(registered.body.operator.status,'pending');
    assert.ok(registered.body.session.token);
    const token=registered.body.session.token;

    const duplicate=await request('/v1/auth/register','POST',{
      role:'carrier',displayName:'Test Courier',phoneE164:phone,password
    });
    assert.equal(duplicate.status,409);

    const login=await request('/v1/auth/login','POST',{identifier:phone,password});
    assert.equal(login.status,200);
    assert.ok(login.body.session.token);

    const me=await request('/v1/auth/me','GET',undefined,token);
    assert.equal(me.status,200);
    assert.equal(me.body.operator.role,'carrier');
    assert.equal(me.body.operator.status,'pending');
    const pendingCreate=await request('/v1/shipments','POST',{
      customerSubject:'customer-ci',customerIssuer:'ci-issuer',
      sender:{name:'Sender'},recipient:{name:'Recipient'},
      pickup:{city:'Giza'},destination:{city:'Cairo'},
      packageDescription:'CI test package',codAmount:0
    },token);
    assert.equal(pendingCreate.status,403);

    const adminDb=new Client({connectionString:process.env.DATABASE_URL,ssl:false});
    await adminDb.connect();
    try { await adminDb.query("UPDATE shipping.operators SET status='approved' WHERE phone_e164=$1",[phone]); }
    finally { await adminDb.end(); }
    const idempotencyKey=`shipment-test-${process.pid}-000001`;
    const payload={
      customerSubject:'customer-ci',customerIssuer:'ci-issuer',
      sender:{name:'Sender'},recipient:{name:'Recipient'},
      pickup:{city:'Giza'},destination:{city:'Cairo'},
      packageDescription:'CI test package',codAmount:0,deliveryFee:75
    };
    const created=await request('/v1/shipments','POST',payload,login.body.session.token);
    assert.equal(created.status,400); // Creation requires an explicit idempotency key header.
    const createResponse=await fetch(base+'/v1/shipments',{
      method:'POST',
      headers:{'content-type':'application/json',authorization:`Bearer ${login.body.session.token}`,'idempotency-key':idempotencyKey},
      body:JSON.stringify(payload)
    });
    const createdBody=await createResponse.json();
    assert.equal(createResponse.status,201);
    assert.ok(createdBody.shipment.tracking_code.startsWith('MG'));
    const replayResponse=await fetch(base+'/v1/shipments',{
      method:'POST',
      headers:{'content-type':'application/json',authorization:`Bearer ${login.body.session.token}`,'idempotency-key':idempotencyKey},
      body:JSON.stringify(payload)
    });
    const replayBody=await replayResponse.json();
    assert.equal(replayResponse.status,200);
    assert.equal(replayBody.replayed,true);
    assert.equal(replayBody.shipment.id,createdBody.shipment.id);
    const mine=await request('/v1/shipments/mine','GET',undefined,login.body.session.token);
    assert.equal(mine.status,200);
    assert.ok(mine.body.shipments.some(item=>item.id===createdBody.shipment.id));

    const logout=await request('/v1/auth/logout','POST',{},token);
    assert.equal(logout.status,200);
    const afterLogout=await request('/v1/auth/me','GET',undefined,token);
    assert.equal(afterLogout.status,401);

    const badPassword=await request('/v1/auth/login','POST',{identifier:phone,password:'wrong-password'});
    assert.equal(badPassword.status,401);
    console.log('Shipping API integration passed: registration, duplicate protection, login, pending-account gate, idempotent shipment creation, replay safety, carrier listing, logout revocation.');
  } finally {
    child.kill('SIGTERM');
    await new Promise(resolve=>child.once('exit',resolve));
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
