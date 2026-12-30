'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { processBatch } = require('../scripts/outbox-worker');
const {spawn} = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const {Client} = require('pg');

const port=Number(process.env.SHIPPING_AUTH_TEST_PORT || 18765);
const base=`http://127.0.0.1:${port}`;
const privateDocumentsDir=path.join(os.tmpdir(),`shipping-api-documents-${process.pid}`);
fs.mkdirSync(privateDocumentsDir,{recursive:true,mode:0o700});
const child=spawn(process.execPath,[path.join(__dirname,'..','src','server.js')],{
  env:{...process.env,PORT:String(port),SESSION_TOKEN_PEPPER:'ci-shipping-session-pepper-32-characters-minimum',PGSSLMODE:'disable',PRIVATE_DOCUMENTS_DIR:privateDocumentsDir},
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
async function request(route,method='GET',body,token,extraHeaders={}) {
  const headers={...extraHeaders};
  if(body) headers['content-type']='application/json';
  if(token) headers.authorization=`Bearer ${token}`;
  const response=await fetch(base+route,{method,headers,body:body?JSON.stringify(body):undefined});
  return {status:response.status,body:await response.json()};
}
async function main() {
  try {
    await waitReady();
    // Marketplace fulfilment stays closed until the signed WordPress bridge is implemented.
    const marketplaceListGate=await request('/v1/marketplace/orders','GET');
    assert.equal(marketplaceListGate.status,404);
    assert.equal(marketplaceListGate.body.error,'not_found');
    const marketplaceMutationGate=await request('/v1/marketplace/orders/test-order/status','POST',{state:'assigned'});
    assert.equal(marketplaceMutationGate.status,404);
    assert.equal(marketplaceMutationGate.body.error,'not_found');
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
    const pwaApplicantPhone=`+201000${String(process.pid+2).slice(-6).padStart(6,'0')}`;
    const pwaApplication=await request('/v1/partners/applications','POST',{
      kind:'carrier',display_name:'PWA Test Carrier',phone_e164:pwaApplicantPhone,
      email:`pwa-${process.pid}@example.test`,password
    });
    assert.equal(pwaApplication.status,201);
    assert.equal(pwaApplication.body.application.kind,'carrier');
    assert.ok(pwaApplication.body.upload_token);
    const originalUploadToken=pwaApplication.body.upload_token;
    const resumedApplication=await request(`/v1/partners/applications/${pwaApplication.body.application.id}/upload-token`,'POST',{
      identity:pwaApplicantPhone,password
    });
    assert.equal(resumedApplication.status,200);
    assert.notEqual(resumedApplication.body.upload_token,originalUploadToken);
    const pngBase64=Buffer.from([137,80,78,71,13,10,26,10,0]).toString('base64');
    const oldUploadToken=await request(`/v1/partners/applications/${pwaApplication.body.application.id}/documents`,'POST',{
      document_type:'commercial_register',file_name:'register.png',file_base64:pngBase64
    },undefined,{'x-application-upload-token':originalUploadToken});
    assert.equal(oldUploadToken.status,401);
    const disallowedDocument=await request(`/v1/partners/applications/${pwaApplication.body.application.id}/documents`,'POST',{
      document_type:'driving_license',file_name:'license.png',file_base64:pngBase64
    },undefined,{'x-application-upload-token':resumedApplication.body.upload_token});
    assert.equal(disallowedDocument.status,400);
    const uploadedPartnerDocuments=[];
    for (const documentType of ['commercial_register','tax_card','representative_id']) {
      const uploaded=await request(`/v1/partners/applications/${pwaApplication.body.application.id}/documents`,'POST',{
        document_type:documentType,file_name:`${documentType}.png`,file_base64:pngBase64
      },undefined,{'x-application-upload-token':resumedApplication.body.upload_token});
      assert.equal(uploaded.status,201);
      uploadedPartnerDocuments.push(uploaded.body.document);
    }

    const courierPhone=`+201000${String(process.pid+1).slice(-6).padStart(6,'0')}`;
    const courierRegistration=await request('/v1/auth/register','POST',{
      role:'courier',displayName:'Test Courier Partner',phoneE164:courierPhone,password
    });
    assert.equal(courierRegistration.status,201);

    const login=await request('/v1/auth/login','POST',{identifier:phone,password});
    const courierLogin=await request('/v1/auth/login','POST',{identifier:courierPhone,password});
    assert.equal(login.status,200);
    assert.ok(login.body.session.token);

    const pwaLogin=await request('/v1/auth/login','POST',{
      identity:phone,password,device_label:'Legacy PWA contract test'
    });
    assert.equal(pwaLogin.status,200);
    assert.equal(pwaLogin.body.actor.kind,'carrier');
    assert.equal(pwaLogin.body.actor.state,'pending');
    assert.equal(pwaLogin.body.actor.display_name,'Test Courier');
    assert.ok(pwaLogin.body.token);
    assert.equal(pwaLogin.body.token,pwaLogin.body.session.token);
    const pwaMe=await request('/v1/auth/me','GET',undefined,pwaLogin.body.token);
    assert.equal(pwaMe.status,200);
    const pwaSessions=await request('/v1/auth/sessions','GET',undefined,pwaLogin.body.token);
    assert.ok(pwaSessions.body.sessions.some(session=>session.device_label==='Legacy PWA contract test'));

    const me=await request('/v1/auth/me','GET',undefined,token);
    assert.equal(me.status,200);
    assert.equal(me.body.operator.role,'carrier');
    assert.equal(me.body.operator.status,'pending');
    const sessionsBefore=await request('/v1/auth/sessions','GET',undefined,login.body.session.token);
    assert.equal(sessionsBefore.status,200);
    assert.ok(sessionsBefore.body.sessions.some(session=>session.current===true));
    const registrationSession=sessionsBefore.body.sessions.find(session=>session.current===false);
    assert.ok(registrationSession);
    const revokedSession=await request(`/v1/auth/sessions/${registrationSession.id}/revoke`,'POST',{},login.body.session.token);
    assert.equal(revokedSession.status,200);
    const sessionsAfter=await request('/v1/auth/sessions','GET',undefined,login.body.session.token);
    assert.equal(sessionsAfter.status,200);
    assert.equal(sessionsAfter.body.sessions.some(session=>session.id===registrationSession.id),false);
    const pendingCreate=await request('/v1/shipments','POST',{
      customerSubject:'customer-ci',customerIssuer:'ci-issuer',
      sender:{name:'Sender'},recipient:{name:'Recipient'},
      pickup:{city:'Giza'},destination:{city:'Cairo'},
      packageDescription:'CI test package',codAmount:0
    },login.body.session.token);
    assert.equal(pendingCreate.status,403);

    const adminDb=new Client({connectionString:process.env.DATABASE_URL,ssl:false});
    await adminDb.connect();
    try {
      await adminDb.query("UPDATE shipping.operators SET status='approved' WHERE phone_e164 IN ($1,$2)",[phone,courierPhone]);
      await adminDb.query(`
        INSERT INTO shipping.dispatch_profiles(operator_id,available,max_active_shipments,service_zones)
        SELECT id,true,3,ARRAY['Giza','Cairo'] FROM shipping.operators WHERE phone_e164=$1
      `,[courierPhone]);
      await adminDb.query(`
        INSERT INTO shipping.quote_requests(customer_subject,customer_issuer,sender,recipient,pickup,destination,package_description,cod_amount)
        VALUES('quote-customer-ci','ci-issuer','{"name":"Sender"}','{"name":"Recipient"}',
          '{"label":"Giza"}','{"label":"Cairo"}','Quote test package',0)
      `);
    } finally { await adminDb.end(); }
    const profileBefore=await request('/v1/courier/dispatch-profile','GET',undefined,courierLogin.body.session.token);
    assert.equal(profileBefore.status,200);
    assert.equal(profileBefore.body.dispatch.available,true);
    const profileUpdated=await request('/v1/courier/dispatch-profile','PATCH',{
      available:true,service_zones:['Giza','Cairo'],max_active_shipments:4
    },courierLogin.body.session.token);
    assert.equal(profileUpdated.status,200);
    assert.equal(profileUpdated.body.dispatch.max_active_shipments,4);
    const eligible=await request('/v1/carrier/couriers/eligible?pickup_zone=Giza&destination_zone=Cairo','GET',undefined,login.body.session.token);
    assert.equal(eligible.status,200);
    assert.ok(eligible.body.couriers.some(item=>item.id===courierRegistration.body.operator.id));
    const quoteRequests=await request('/v1/carrier/shipping-quote-requests','GET',undefined,login.body.session.token);
    assert.equal(quoteRequests.status,200);
    assert.equal(quoteRequests.body.requests.length,1);
    const quoteRequestId=quoteRequests.body.requests[0].id;
    const quoteOffer=await request(`/v1/shipping/quote-requests/${quoteRequestId}/offers`,'POST',{
      amount:125,note:'CI quote offer'
    },login.body.session.token);
    assert.equal(quoteOffer.status,201);
    const duplicateQuoteOffer=await request(`/v1/shipping/quote-requests/${quoteRequestId}/offers`,'POST',{
      amount:130,note:'Duplicate quote offer'
    },login.body.session.token);
    assert.equal(duplicateQuoteOffer.status,409);
    const myQuoteOffers=await request('/v1/carrier/shipping-quote-offers/mine','GET',undefined,login.body.session.token);
    assert.equal(myQuoteOffers.status,200);
    assert.equal(myQuoteOffers.body.offers.length,1);

    const customerRequestResponse=await fetch(base+'/v1/customer/quote-requests',{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({
        sender:{name:'Guest Sender',phone:'+201000000011'},recipient:{name:'Guest Recipient',phone:'+201000000012'},
        pickup:{label:'Giza pickup'},destination:{label:'Cairo destination'},
        packageDescription:'Customer quote request test',codAmount:25
      })
    });
    const customerRequestBody=await customerRequestResponse.json();
    assert.equal(customerRequestResponse.status,201);
    assert.ok(customerRequestBody.customerAccessToken);
    assert.match(customerRequestBody.customerAccessToken,/^[A-Za-z0-9_-]{40,60}$/);
    const invalidCustomerRequest=await fetch(base+'/v1/customer/quote-requests',{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({sender:[],recipient:{},pickup:{},destination:{},packageDescription:'x'})
    });
    assert.equal(invalidCustomerRequest.status,400);
    const quoteAuditDb=new Client({connectionString:process.env.DATABASE_URL,ssl:false});
    await quoteAuditDb.connect();
    try {
      const stored=await quoteAuditDb.query(
        'SELECT customer_access_token_hash FROM shipping.quote_requests WHERE id=$1',
        [customerRequestBody.request.id]
      );
      assert.match(stored.rows[0].customer_access_token_hash,/^[0-9a-f]{64}$/);
      assert.notEqual(stored.rows[0].customer_access_token_hash,customerRequestBody.customerAccessToken);
      const outbox=await quoteAuditDb.query(
        "SELECT count(*)::int AS count FROM shipping.integration_outbox WHERE event_type='shipping.quote_request.created' AND payload->>'requestId'=$1",
        [customerRequestBody.request.id]
      );
      assert.equal(outbox.rows[0].count,1);
    } finally { await quoteAuditDb.end(); }
    const customerRequestId=customerRequestBody.request.id;
    const customerOffer=await request(`/v1/shipping/quote-requests/${customerRequestId}/offers`,'POST',{
      amount:145,note:'Customer-facing quote'
    },login.body.session.token);
    assert.equal(customerOffer.status,201);
    const customerOffersResponse=await fetch(base+`/v1/customer/quote-requests/${customerRequestId}/offers`,{
      headers:{'x-customer-access-token':customerRequestBody.customerAccessToken}
    });
    const customerOffersBody=await customerOffersResponse.json();
    assert.equal(customerOffersResponse.status,200);
    assert.equal(customerOffersBody.offers.length,1);
    assert.equal(customerOffersBody.offers[0].amount,'145.00');
    const unauthorizedCustomerOffers=await fetch(base+`/v1/customer/quote-requests/${customerRequestId}/offers`);
    assert.equal(unauthorizedCustomerOffers.status,401);
    const acceptedResponse=await fetch(base+`/v1/customer/quote-requests/${customerRequestId}/accept`,{
      method:'POST',headers:{'content-type':'application/json','x-customer-access-token':customerRequestBody.customerAccessToken},
      body:JSON.stringify({offerId:customerOffer.body.offer.id})
    });
    const acceptedBody=await acceptedResponse.json();
    assert.equal(acceptedResponse.status,201);
    assert.equal(acceptedBody.shipment.state,'created');
    assert.ok(acceptedBody.shipment.tracking_code);
    assert.equal(acceptedBody.acceptedOffer.id,customerOffer.body.offer.id);
    const acceptedReplay=await fetch(base+`/v1/customer/quote-requests/${customerRequestId}/accept`,{
      method:'POST',headers:{'content-type':'application/json','x-customer-access-token':customerRequestBody.customerAccessToken},
      body:JSON.stringify({offerId:customerOffer.body.offer.id})
    });
    const acceptedReplayBody=await acceptedReplay.json();
    assert.equal(acceptedReplay.status,200);
    assert.equal(acceptedReplayBody.replayed,true);
    assert.equal(acceptedReplayBody.shipment.id,acceptedBody.shipment.id);

    const customerDisputeResponse=await fetch(base+`/v1/customer/quote-requests/${customerRequestId}/disputes`,{
      method:'POST',
      headers:{'content-type':'application/json','x-customer-access-token':customerRequestBody.customerAccessToken},
      body:JSON.stringify({category:'delay',subject:'Customer delivery delay',description:'The shipment has not arrived within the expected delivery window.'})
    });
    const customerDisputeBody=await customerDisputeResponse.json();
    assert.equal(customerDisputeResponse.status,201);
    assert.equal(customerDisputeBody.dispute.status,'open');
    const customerDisputeList=await fetch(base+`/v1/customer/quote-requests/${customerRequestId}/disputes`,{
      headers:{'x-customer-access-token':customerRequestBody.customerAccessToken}
    });
    const customerDisputeListBody=await customerDisputeList.json();
    assert.equal(customerDisputeList.status,200);
    assert.equal(customerDisputeListBody.disputes.length,1);
    const duplicateCustomerDispute=await fetch(base+`/v1/customer/quote-requests/${customerRequestId}/disputes`,{
      method:'POST',
      headers:{'content-type':'application/json','x-customer-access-token':customerRequestBody.customerAccessToken},
      body:JSON.stringify({category:'other',subject:'Another customer dispute',description:'A second active dispute should be rejected.'})
    });
    assert.equal(duplicateCustomerDispute.status,409);
    const unauthorizedCustomerDispute=await fetch(base+`/v1/customer/quote-requests/${customerRequestId}/disputes`,{method:'POST'});
    assert.equal(unauthorizedCustomerDispute.status,401);

    // Exercise the exact legacy PWA create route and snake_case payload.
    const legacyPwaKey=`legacy-pwa-shipment-${process.pid}`;
    const legacyPwaPayload={
      sender:{name:'PWA Sender',phone:'+201000000001'},
      recipient:{name:'PWA Recipient',phone:'+201000000002'},
      pickup:{label:'Giza pickup'},
      destination:{label:'Cairo destination'},
      package_description:'PWA contract parcel',
      delivery_fee:45,
      cod_amount:25
    };
    const legacyPwaCreated=await fetch(base+'/v1/carrier/shipments',{
      method:'POST',
      headers:{'content-type':'application/json',authorization:`Bearer ${login.body.session.token}`,'idempotency-key':legacyPwaKey},
      body:JSON.stringify(legacyPwaPayload)
    });
    const legacyPwaBody=await legacyPwaCreated.json();
    assert.equal(legacyPwaCreated.status,201);
    assert.ok(legacyPwaBody.shipment.id);
    assert.ok(legacyPwaBody.shipment.tracking_code.startsWith('MG'));
    const legacyPwaReplay=await fetch(base+'/v1/carrier/shipments',{
      method:'POST',
      headers:{'content-type':'application/json',authorization:`Bearer ${login.body.session.token}`,'idempotency-key':legacyPwaKey},
      body:JSON.stringify(legacyPwaPayload)
    });
    const legacyPwaReplayBody=await legacyPwaReplay.json();
    assert.equal(legacyPwaReplay.status,200);
    assert.equal(legacyPwaReplayBody.replayed,true);
    assert.equal(legacyPwaReplayBody.shipment.id,legacyPwaBody.shipment.id);
    const legacyPwaMissingDescription=await fetch(base+'/v1/carrier/shipments',{
      method:'POST',
      headers:{'content-type':'application/json',authorization:`Bearer ${login.body.session.token}`,'idempotency-key':`legacy-pwa-missing-${process.pid}`},
      body:JSON.stringify({...legacyPwaPayload,package_description:''})
    });
    assert.equal(legacyPwaMissingDescription.status,400);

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
    const publicTracking=await request('/v1/tracking/'+createdBody.shipment.tracking_code);
    assert.equal(publicTracking.status,200);
    assert.equal(publicTracking.body.tracking.tracking_code,createdBody.shipment.tracking_code);
    assert.ok(Array.isArray(publicTracking.body.tracking.events));
    assert.equal(Object.hasOwn(publicTracking.body.tracking,'recipient'),false);
    const replayResponse=await fetch(base+'/v1/shipments',{
      method:'POST',
      headers:{'content-type':'application/json',authorization:`Bearer ${login.body.session.token}`,'idempotency-key':idempotencyKey},
      body:JSON.stringify(payload)
    });
    const replayBody=await replayResponse.json();
    assert.equal(replayResponse.status,200);
    assert.equal(replayBody.replayed,true);
    assert.equal(replayBody.shipment.id,createdBody.shipment.id);
    const changedPayload={...payload,packageDescription:'Different parcel payload'};
    const keyConflict=await fetch(base+'/v1/shipments',{
      method:'POST',
      headers:{'content-type':'application/json',authorization:`Bearer ${login.body.session.token}`,'idempotency-key':idempotencyKey},
      body:JSON.stringify(changedPayload)
    });
    assert.equal(keyConflict.status,409);
    const mine=await request('/v1/shipments/mine','GET',undefined,login.body.session.token);
    assert.equal(mine.status,200);
    assert.ok(mine.body.shipments.some(item=>item.id===createdBody.shipment.id));
    const carrierPwaMine=await request('/v1/carrier/shipments/mine','GET',undefined,login.body.session.token);
    assert.equal(carrierPwaMine.status,200);
    assert.ok(carrierPwaMine.body.shipments.some(item=>item.id===createdBody.shipment.id));
    const courierWrongRole=await request('/v1/courier/shipments/mine','GET',undefined,login.body.session.token);
    assert.equal(courierWrongRole.status,403);

    const assigned=await request('/v1/carrier/shipments/assign','POST',{
      shipment_id:createdBody.shipment.id,
      courier_id:courierRegistration.body.operator.id
    },login.body.session.token);
    assert.equal(assigned.status,200);
    assert.equal(assigned.body.state,'assigned');
    const duplicateAssignment=await request(`/v1/shipments/${createdBody.shipment.id}/assign`,'POST',{
      courierId:courierRegistration.body.operator.id
    },login.body.session.token);
    assert.equal(duplicateAssignment.status,409);
    const courierMine=await request('/v1/shipments/mine','GET',undefined,courierLogin.body.session.token);
    assert.ok(courierMine.body.shipments.some(item=>item.id===createdBody.shipment.id));
    const courierPwaMine=await request('/v1/courier/shipments/mine','GET',undefined,courierLogin.body.session.token);
    assert.equal(courierPwaMine.status,200);
    assert.ok(courierPwaMine.body.shipments.some(item=>item.id===createdBody.shipment.id));
    assert.equal(courierPwaMine.body.shipments.find(item=>item.id===createdBody.shipment.id).pickup.city,'Giza');
    const carrierWrongRole=await request('/v1/carrier/shipments/mine','GET',undefined,courierLogin.body.session.token);
    assert.equal(carrierWrongRole.status,403);
    const carrierCannotAdvanceCourierState=await request(`/v1/carrier/shipments/${createdBody.shipment.id}/status`,'POST',{state:'picked_up'},login.body.session.token);
    assert.equal(carrierCannotAdvanceCourierState.status,400);
    const carrierCannotShareCourierLocation=await request(`/v1/courier/shipments/${createdBody.shipment.id}/location`,'POST',{
      latitude:29.987,longitude:31.125
    },login.body.session.token);
    assert.equal(carrierCannotShareCourierLocation.status,403);
    const invalidLocation=await request(`/v1/courier/shipments/${createdBody.shipment.id}/location`,'POST',{
      latitude:91,longitude:31.125
    },courierLogin.body.session.token);
    assert.equal(invalidLocation.status,400);
    const locationStarted=await request(`/v1/courier/shipments/${createdBody.shipment.id}/location`,'POST',{
      latitude:29.987,longitude:31.125
    },courierLogin.body.session.token);
    assert.equal(locationStarted.status,200);
    assert.equal(locationStarted.body.sharing_enabled,true);
    const carrierLocation=await request(`/v1/shipping/shipments/${createdBody.shipment.id}/location`,'GET',undefined,login.body.session.token);
    assert.equal(carrierLocation.status,200);
    assert.equal(carrierLocation.body.location.latitude,29.987);
    const locationStopped=await request(`/v1/courier/shipments/${createdBody.shipment.id}/location/stop`,'POST',{},courierLogin.body.session.token);
    assert.equal(locationStopped.status,200);
    const carrierLocationAfterStop=await request(`/v1/shipping/shipments/${createdBody.shipment.id}/location`,'GET',undefined,login.body.session.token);
    assert.equal(carrierLocationAfterStop.status,200);
    assert.equal(carrierLocationAfterStop.body.location,null);
    const locationRestarted=await request(`/v1/courier/shipments/${createdBody.shipment.id}/location`,'POST',{
      latitude:29.988,longitude:31.126
    },courierLogin.body.session.token);
    assert.equal(locationRestarted.status,200);

    for (const state of ['picked_up','in_transit','delivered']) {
      const transition=await request(`/v1/carrier/shipments/${createdBody.shipment.id}/status`,'POST',{state},courierLogin.body.session.token);
      assert.equal(transition.status,200);
      assert.equal(transition.body.state,state);
    }
    const openedDispute=await request(`/v1/shipping/shipments/${createdBody.shipment.id}/disputes`,'POST',{
      category:'delay',subject:'Delivery delay',description:'The delivery is later than the agreed delivery window.'
    },login.body.session.token);
    assert.equal(openedDispute.status,201);
    assert.equal(openedDispute.body.dispute.status,'open');
    const invalidDispute=await request(`/v1/shipping/shipments/${createdBody.shipment.id}/disputes`,'POST',{
      category:'unknown',subject:'Bad',description:'This description is long enough.'
    },login.body.session.token);
    assert.equal(invalidDispute.status,400);
    const courierDispute=await request(`/v1/shipping/shipments/${createdBody.shipment.id}/disputes`,'POST',{
      category:'other',subject:'Wrong courier',description:'This should be denied for the carrier role mismatch.'
    },courierLogin.body.session.token);
    assert.equal(courierDispute.status,201);

    const invalidTransition=await request(`/v1/carrier/shipments/${createdBody.shipment.id}/status`,'POST',{state:'picked_up'},courierLogin.body.session.token);
    assert.equal(invalidTransition.status,409);
    const terminalLocation=await request(`/v1/shipping/shipments/${createdBody.shipment.id}/location`,'GET',undefined,login.body.session.token);
    assert.equal(terminalLocation.status,200);
    assert.equal(terminalLocation.body.location,null);
    // Notifications are materialized asynchronously from the durable outbox.
    // Drain bounded batches here so this integration test verifies the real delivery path.
    const notificationDb=new Client({connectionString:process.env.DATABASE_URL,ssl:false});
    await notificationDb.connect();
    try {
      for (let attempt=0;attempt<10;attempt++) {
        await processBatch();
        const delivered=await notificationDb.query(
          "SELECT 1 FROM shipping.notifications WHERE operator_id=$1 AND event_type='shipping.shipment.delivered' AND payload->>'shipmentId'=$2 LIMIT 1",
          [courierRegistration.body.operator.id,createdBody.shipment.id]
        );
        if (delivered.rowCount) break;
      }
    } finally { await notificationDb.end(); }
    const courierNotifications=await request('/v1/shipping/notifications','GET',undefined,courierLogin.body.session.token);
    assert.equal(courierNotifications.status,200);
    assert.ok(courierNotifications.body.notifications.some(item=>item.event_type==='shipping.shipment.delivered' && item.payload?.shipmentId===createdBody.shipment.id));
    const carrierNotifications=await request('/v1/shipping/notifications','GET',undefined,login.body.session.token);
    assert.equal(carrierNotifications.status,200);
    assert.ok(carrierNotifications.body.notifications.some(item=>item.event_type==='shipping.shipment.assigned' && item.payload?.shipmentId===createdBody.shipment.id));
    const courierDeliveredNotification=courierNotifications.body.notifications.find(item=>item.event_type==='shipping.shipment.delivered' && item.payload?.shipmentId===createdBody.shipment.id);
    const carrierAssignedNotification=carrierNotifications.body.notifications.find(item=>item.event_type==='shipping.shipment.assigned' && item.payload?.shipmentId===createdBody.shipment.id);
    assert.ok(courierDeliveredNotification?.id);
    assert.ok(carrierAssignedNotification?.id);
    const markCarrierRead=await request(`/v1/shipping/notifications/${carrierAssignedNotification.id}/read`,'PATCH',{},login.body.session.token);
    assert.equal(markCarrierRead.status,200);
    assert.equal(markCarrierRead.body.notification.id,carrierAssignedNotification.id);
    assert.ok(markCarrierRead.body.notification.read_at);
    const carrierUnread=await request('/v1/shipping/notifications?unread=true','GET',undefined,login.body.session.token);
    assert.equal(carrierUnread.status,200);
    assert.ok(!carrierUnread.body.notifications.some(item=>item.id===carrierAssignedNotification.id));
    const crossOperatorRead=await request(`/v1/shipping/notifications/${courierDeliveredNotification.id}/read`,'PATCH',{},login.body.session.token);
    assert.equal(crossOperatorRead.status,404);

    const adminDb2=new Client({connectionString:process.env.DATABASE_URL,ssl:false});
    const adminToken=crypto.randomBytes(32).toString('base64url');
    const adminTokenHash=crypto.createHmac('sha256','ci-shipping-session-pepper-32-characters-minimum').update(adminToken).digest('hex');
    const adminPassword='CI-Shipping-Admin-Password-2026!';
    const adminSalt=crypto.randomBytes(16);
    const adminPasswordHash=['scrypt',adminSalt.toString('hex'),crypto.scryptSync(adminPassword,adminSalt,64).toString('hex')].join(String.fromCharCode(36));
    let adminId;
    try {
      await adminDb2.connect();
      await adminDb2.query("UPDATE shipping.operators SET status='pending' WHERE phone_e164=$1",[courierPhone]);
      adminId=(await adminDb2.query(
        "INSERT INTO shipping.operators(role,display_name,phone_e164,email,password_hash,status) VALUES('shipping_admin','CI Shipping Admin','+201099999999','ci-admin@example.test',$1,'approved') RETURNING id",
        [adminPasswordHash]
      )).rows[0].id;
      await adminDb2.query(
        "INSERT INTO shipping.operator_sessions(operator_id,token_hash,expires_at) VALUES($1,$2,now()+interval '10 minutes')",
        [adminId,adminTokenHash]
      );
      for (const [documentType,expiresOn] of [
        ['national_id',null],['driving_license','2099-01-01'],['vehicle_registration','2099-01-01']
      ]) {
        await adminDb2.query(
          "INSERT INTO shipping.partner_documents(operator_id,document_type,storage_key,mime_type,byte_size,expires_on,review_status) VALUES($1,$2,$3,'image/png',9,$4,'accepted')",
          [courierRegistration.body.operator.id,documentType,crypto.randomUUID()+'.private',expiresOn]
        );
      }
    } finally { await adminDb2.end(); }
    const adminPwaLogin=await request('/v1/auth/login','POST',{
      identity:'+201099999999',password:adminPassword,device_label:'Shipping disputes admin PWA'
    });
    assert.equal(adminPwaLogin.status,200);
    assert.equal(adminPwaLogin.body.actor.kind,'shipping_admin');
    assert.equal(adminPwaLogin.body.actor.state,'approved');
    assert.equal(adminPwaLogin.body.actor.display_name,'CI Shipping Admin');
    assert.equal(adminPwaLogin.body.token,adminPwaLogin.body.session.token);
    const adminPwaSession=await request('/v1/admin/disputes?status=open','GET',undefined,adminPwaLogin.body.token);
    assert.equal(adminPwaSession.status,200);
    const adminOpenDisputes=await request('/v1/admin/disputes?status=open','GET',undefined,adminPwaLogin.body.token);
    assert.equal(adminOpenDisputes.status,200);
    assert.ok(adminOpenDisputes.body.disputes.some(item=>item.id===openedDispute.body.dispute.id));
    const adminReviewDispute=await request(`/v1/admin/disputes/${openedDispute.body.dispute.id}/review`,'POST',{
      status:'in_review',note:'Reviewing the delivery evidence.'
    },adminPwaLogin.body.token);
    assert.equal(adminReviewDispute.status,200);
    assert.equal(adminReviewDispute.body.dispute.status,'in_review');
    const adminInReviewDisputes=await request('/v1/admin/disputes?status=in_review','GET',undefined,adminPwaLogin.body.token);
    assert.ok(adminInReviewDisputes.body.disputes.some(item=>item.id===openedDispute.body.dispute.id));
    const adminResolveDispute=await request(`/v1/admin/disputes/${openedDispute.body.dispute.id}/review`,'POST',{
      status:'resolved',note:'Resolved after reviewing the evidence.'
    },adminToken);
    assert.equal(adminResolveDispute.status,200);
    assert.equal(adminResolveDispute.body.dispute.status,'resolved');
    const closedDisputeReview=await request(`/v1/admin/disputes/${openedDispute.body.dispute.id}/review`,'POST',{
      status:'rejected',note:'Attempt to change a closed dispute.'
    },adminToken);
    assert.equal(closedDisputeReview.status,409);
    const invalidDisputeReview=await request(`/v1/admin/disputes/${openedDispute.body.dispute.id}/review`,'POST',{
      status:'resolved',note:'no'
    },adminToken);
    assert.equal(invalidDisputeReview.status,400);

    const applicationDocuments=await request(`/v1/admin/partners/${pwaApplication.body.application.id}/documents`,'GET',undefined,adminToken);
    assert.equal(applicationDocuments.status,200);
    assert.equal(applicationDocuments.body.documents.length,3);
    const privateDocumentDownload=await fetch(base+`/v1/admin/partners/${pwaApplication.body.application.id}/documents/${uploadedPartnerDocuments[0].id}/file`,{
      headers:{authorization:`Bearer ${adminPwaLogin.body.token}`}
    });
    assert.equal(privateDocumentDownload.status,200);
    assert.equal(privateDocumentDownload.headers.get('cache-control'),'no-store');
    const privateDocumentBytes=Buffer.from(await privateDocumentDownload.arrayBuffer());
    assert.deepEqual(privateDocumentBytes,Buffer.from([137,80,78,71,13,10,26,10,0]));
    for (const document of uploadedPartnerDocuments) {
      const reviewed=await request(`/v1/admin/partners/${pwaApplication.body.application.id}/documents/${document.id}/review`,'POST',{
        decision:'accepted',note:'Document verified by CI fixture.'
      },adminToken);
      assert.equal(reviewed.status,200);
      assert.equal(reviewed.body.review_status,'accepted');
    }
    const approvedPwaApplicant=await request(`/v1/admin/partners/${pwaApplication.body.application.id}/review`,'POST',{
      decision:'approve',note:'Required verified documents are present.'
    },adminToken);
    assert.equal(approvedPwaApplicant.status,200);
    assert.equal(approvedPwaApplicant.body.status,'approved');

    const pendingPartners=await request('/v1/admin/partners?status=pending','GET',undefined,adminToken);
    assert.equal(pendingPartners.status,200);
    assert.ok(pendingPartners.body.partners.some(item=>item.id===courierRegistration.body.operator.id));
    const approvedPartner=await request(`/v1/admin/partners/${courierRegistration.body.operator.id}/review`,'POST',{
      decision:'approve',note:'CI verification passed'
    },adminToken);
    assert.equal(approvedPartner.status,200);
    assert.equal(approvedPartner.body.status,'approved');
    const suspendedPartner=await request(`/v1/admin/partners/${courierRegistration.body.operator.id}/review`,'POST',{
      decision:'suspend',note:'CI suspension path'
    },adminToken);
    assert.equal(suspendedPartner.status,200);
    assert.equal(suspendedPartner.body.status,'suspended');

    const logout=await request('/v1/auth/logout','POST',{},login.body.session.token);
    assert.equal(logout.status,200);
    const afterLogout=await request('/v1/auth/me','GET',undefined,login.body.session.token);
    assert.equal(afterLogout.status,401);

    const badPassword=await request('/v1/auth/login','POST',{identifier:phone,password:'wrong-password'});
    assert.equal(badPassword.status,401);
    console.log('Shipping API integration passed: registration, duplicate protection, PWA admin login/role contract, login, approval gates, legacy PWA shipment creation and replay safety, idempotent shipment creation, privacy-limited public tracking, replay safety, atomic courier assignment, state transitions, invalid-transition rejection, dispatch profile, eligible courier discovery, carrier quote request listing/offers, guest customer quote creation, private offer retrieval, atomic offer acceptance and replay safety, customer dispute creation, private status lookup and duplicate protection, admin partner approval/suspension audit, logout revocation.');
  } finally {
    child.kill('SIGTERM');
    await new Promise(resolve=>child.once('exit',resolve));
    fs.rmSync(privateDocumentsDir,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
+adminSalt.toString('hex')+'
      await adminDb2.query(
        "INSERT INTO shipping.operator_sessions(operator_id,token_hash,expires_at) VALUES($1,$2,now()+interval '10 minutes')",
        [adminId,adminTokenHash]
      );
      for (const [documentType,expiresOn] of [
        ['national_id',null],['driving_license','2099-01-01'],['vehicle_registration','2099-01-01']
      ]) {
        await adminDb2.query(
          "INSERT INTO shipping.partner_documents(operator_id,document_type,storage_key,mime_type,byte_size,expires_on,review_status) VALUES($1,$2,$3,'image/png',9,$4,'accepted')",
          [courierRegistration.body.operator.id,documentType,crypto.randomUUID()+'.private',expiresOn]
        );
      }
    } finally { await adminDb2.end(); }
    const adminOpenDisputes=await request('/v1/admin/disputes?status=open','GET',undefined,adminToken);
    assert.equal(adminOpenDisputes.status,200);
    assert.ok(adminOpenDisputes.body.disputes.some(item=>item.id===openedDispute.body.dispute.id));
    const adminReviewDispute=await request(`/v1/admin/disputes/${openedDispute.body.dispute.id}/review`,'POST',{
      status:'in_review',note:'Reviewing the delivery evidence.'
    },adminToken);
    assert.equal(adminReviewDispute.status,200);
    assert.equal(adminReviewDispute.body.dispute.status,'in_review');
    const adminInReviewDisputes=await request('/v1/admin/disputes?status=in_review','GET',undefined,adminToken);
    assert.ok(adminInReviewDisputes.body.disputes.some(item=>item.id===openedDispute.body.dispute.id));
    const adminResolveDispute=await request(`/v1/admin/disputes/${openedDispute.body.dispute.id}/review`,'POST',{
      status:'resolved',note:'Resolved after reviewing the evidence.'
    },adminToken);
    assert.equal(adminResolveDispute.status,200);
    assert.equal(adminResolveDispute.body.dispute.status,'resolved');
    const closedDisputeReview=await request(`/v1/admin/disputes/${openedDispute.body.dispute.id}/review`,'POST',{
      status:'rejected',note:'Attempt to change a closed dispute.'
    },adminToken);
    assert.equal(closedDisputeReview.status,409);
    const invalidDisputeReview=await request(`/v1/admin/disputes/${openedDispute.body.dispute.id}/review`,'POST',{
      status:'resolved',note:'no'
    },adminToken);
    assert.equal(invalidDisputeReview.status,400);

    const applicationDocuments=await request(`/v1/admin/partners/${pwaApplication.body.application.id}/documents`,'GET',undefined,adminToken);
    assert.equal(applicationDocuments.status,200);
    assert.equal(applicationDocuments.body.documents.length,3);
    const privateDocumentDownload=await fetch(base+`/v1/admin/partners/${pwaApplication.body.application.id}/documents/${uploadedPartnerDocuments[0].id}/file`,{
      headers:{authorization:`Bearer ${adminToken}`}
    });
    assert.equal(privateDocumentDownload.status,200);
    assert.equal(privateDocumentDownload.headers.get('cache-control'),'no-store');
    const privateDocumentBytes=Buffer.from(await privateDocumentDownload.arrayBuffer());
    assert.deepEqual(privateDocumentBytes,Buffer.from([137,80,78,71,13,10,26,10,0]));
    for (const document of uploadedPartnerDocuments) {
      const reviewed=await request(`/v1/admin/partners/${pwaApplication.body.application.id}/documents/${document.id}/review`,'POST',{
        decision:'accepted',note:'Document verified by CI fixture.'
      },adminToken);
      assert.equal(reviewed.status,200);
      assert.equal(reviewed.body.review_status,'accepted');
    }
    const approvedPwaApplicant=await request(`/v1/admin/partners/${pwaApplication.body.application.id}/review`,'POST',{
      decision:'approve',note:'Required verified documents are present.'
    },adminToken);
    assert.equal(approvedPwaApplicant.status,200);
    assert.equal(approvedPwaApplicant.body.status,'approved');

    const pendingPartners=await request('/v1/admin/partners?status=pending','GET',undefined,adminToken);
    assert.equal(pendingPartners.status,200);
    assert.ok(pendingPartners.body.partners.some(item=>item.id===courierRegistration.body.operator.id));
    const approvedPartner=await request(`/v1/admin/partners/${courierRegistration.body.operator.id}/review`,'POST',{
      decision:'approve',note:'CI verification passed'
    },adminToken);
    assert.equal(approvedPartner.status,200);
    assert.equal(approvedPartner.body.status,'approved');
    const suspendedPartner=await request(`/v1/admin/partners/${courierRegistration.body.operator.id}/review`,'POST',{
      decision:'suspend',note:'CI suspension path'
    },adminToken);
    assert.equal(suspendedPartner.status,200);
    assert.equal(suspendedPartner.body.status,'suspended');

    const logout=await request('/v1/auth/logout','POST',{},login.body.session.token);
    assert.equal(logout.status,200);
    const afterLogout=await request('/v1/auth/me','GET',undefined,login.body.session.token);
    assert.equal(afterLogout.status,401);

    const badPassword=await request('/v1/auth/login','POST',{identifier:phone,password:'wrong-password'});
    assert.equal(badPassword.status,401);
    console.log('Shipping API integration passed: registration, duplicate protection, login, approval gates, legacy PWA shipment creation and replay safety, idempotent shipment creation, privacy-limited public tracking, replay safety, atomic courier assignment, state transitions, invalid-transition rejection, dispatch profile, eligible courier discovery, carrier quote request listing/offers, guest customer quote creation, private offer retrieval, atomic offer acceptance and replay safety, customer dispute creation, private status lookup and duplicate protection, admin partner approval/suspension audit, logout revocation.');
  } finally {
    child.kill('SIGTERM');
    await new Promise(resolve=>child.once('exit',resolve));
    fs.rmSync(privateDocumentsDir,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
+crypto.scryptSync(adminPassword,adminSalt,64).toString('hex');
    let adminId;
    try {
      await adminDb2.connect();
      await adminDb2.query("UPDATE shipping.operators SET status='pending' WHERE phone_e164=$1",[courierPhone]);
      adminId=(await adminDb2.query(
        "INSERT INTO shipping.operators(role,display_name,phone_e164,email,password_hash,status) VALUES('shipping_admin','CI Shipping Admin','+201099999999','ci-admin@example.test',$1,'approved') RETURNING id",
        [adminPasswordHash]
      )).rows[0].id;
      await adminDb2.query(
        "INSERT INTO shipping.operator_sessions(operator_id,token_hash,expires_at) VALUES($1,$2,now()+interval '10 minutes')",
        [adminId,adminTokenHash]
      );
      for (const [documentType,expiresOn] of [
        ['national_id',null],['driving_license','2099-01-01'],['vehicle_registration','2099-01-01']
      ]) {
        await adminDb2.query(
          "INSERT INTO shipping.partner_documents(operator_id,document_type,storage_key,mime_type,byte_size,expires_on,review_status) VALUES($1,$2,$3,'image/png',9,$4,'accepted')",
          [courierRegistration.body.operator.id,documentType,crypto.randomUUID()+'.private',expiresOn]
        );
      }
    } finally { await adminDb2.end(); }
    const adminOpenDisputes=await request('/v1/admin/disputes?status=open','GET',undefined,adminToken);
    assert.equal(adminOpenDisputes.status,200);
    assert.ok(adminOpenDisputes.body.disputes.some(item=>item.id===openedDispute.body.dispute.id));
    const adminReviewDispute=await request(`/v1/admin/disputes/${openedDispute.body.dispute.id}/review`,'POST',{
      status:'in_review',note:'Reviewing the delivery evidence.'
    },adminToken);
    assert.equal(adminReviewDispute.status,200);
    assert.equal(adminReviewDispute.body.dispute.status,'in_review');
    const adminInReviewDisputes=await request('/v1/admin/disputes?status=in_review','GET',undefined,adminToken);
    assert.ok(adminInReviewDisputes.body.disputes.some(item=>item.id===openedDispute.body.dispute.id));
    const adminResolveDispute=await request(`/v1/admin/disputes/${openedDispute.body.dispute.id}/review`,'POST',{
      status:'resolved',note:'Resolved after reviewing the evidence.'
    },adminToken);
    assert.equal(adminResolveDispute.status,200);
    assert.equal(adminResolveDispute.body.dispute.status,'resolved');
    const closedDisputeReview=await request(`/v1/admin/disputes/${openedDispute.body.dispute.id}/review`,'POST',{
      status:'rejected',note:'Attempt to change a closed dispute.'
    },adminToken);
    assert.equal(closedDisputeReview.status,409);
    const invalidDisputeReview=await request(`/v1/admin/disputes/${openedDispute.body.dispute.id}/review`,'POST',{
      status:'resolved',note:'no'
    },adminToken);
    assert.equal(invalidDisputeReview.status,400);

    const applicationDocuments=await request(`/v1/admin/partners/${pwaApplication.body.application.id}/documents`,'GET',undefined,adminToken);
    assert.equal(applicationDocuments.status,200);
    assert.equal(applicationDocuments.body.documents.length,3);
    const privateDocumentDownload=await fetch(base+`/v1/admin/partners/${pwaApplication.body.application.id}/documents/${uploadedPartnerDocuments[0].id}/file`,{
      headers:{authorization:`Bearer ${adminToken}`}
    });
    assert.equal(privateDocumentDownload.status,200);
    assert.equal(privateDocumentDownload.headers.get('cache-control'),'no-store');
    const privateDocumentBytes=Buffer.from(await privateDocumentDownload.arrayBuffer());
    assert.deepEqual(privateDocumentBytes,Buffer.from([137,80,78,71,13,10,26,10,0]));
    for (const document of uploadedPartnerDocuments) {
      const reviewed=await request(`/v1/admin/partners/${pwaApplication.body.application.id}/documents/${document.id}/review`,'POST',{
        decision:'accepted',note:'Document verified by CI fixture.'
      },adminToken);
      assert.equal(reviewed.status,200);
      assert.equal(reviewed.body.review_status,'accepted');
    }
    const approvedPwaApplicant=await request(`/v1/admin/partners/${pwaApplication.body.application.id}/review`,'POST',{
      decision:'approve',note:'Required verified documents are present.'
    },adminToken);
    assert.equal(approvedPwaApplicant.status,200);
    assert.equal(approvedPwaApplicant.body.status,'approved');

    const pendingPartners=await request('/v1/admin/partners?status=pending','GET',undefined,adminToken);
    assert.equal(pendingPartners.status,200);
    assert.ok(pendingPartners.body.partners.some(item=>item.id===courierRegistration.body.operator.id));
    const approvedPartner=await request(`/v1/admin/partners/${courierRegistration.body.operator.id}/review`,'POST',{
      decision:'approve',note:'CI verification passed'
    },adminToken);
    assert.equal(approvedPartner.status,200);
    assert.equal(approvedPartner.body.status,'approved');
    const suspendedPartner=await request(`/v1/admin/partners/${courierRegistration.body.operator.id}/review`,'POST',{
      decision:'suspend',note:'CI suspension path'
    },adminToken);
    assert.equal(suspendedPartner.status,200);
    assert.equal(suspendedPartner.body.status,'suspended');

    const logout=await request('/v1/auth/logout','POST',{},login.body.session.token);
    assert.equal(logout.status,200);
    const afterLogout=await request('/v1/auth/me','GET',undefined,login.body.session.token);
    assert.equal(afterLogout.status,401);

    const badPassword=await request('/v1/auth/login','POST',{identifier:phone,password:'wrong-password'});
    assert.equal(badPassword.status,401);
    console.log('Shipping API integration passed: registration, duplicate protection, login, approval gates, legacy PWA shipment creation and replay safety, idempotent shipment creation, privacy-limited public tracking, replay safety, atomic courier assignment, state transitions, invalid-transition rejection, dispatch profile, eligible courier discovery, carrier quote request listing/offers, guest customer quote creation, private offer retrieval, atomic offer acceptance and replay safety, customer dispute creation, private status lookup and duplicate protection, admin partner approval/suspension audit, logout revocation.');
  } finally {
    child.kill('SIGTERM');
    await new Promise(resolve=>child.once('exit',resolve));
    fs.rmSync(privateDocumentsDir,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
