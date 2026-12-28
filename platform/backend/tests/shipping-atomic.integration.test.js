'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const net = require('node:net');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { Pool } = require('pg');
const { hashPassword } = require('../src/security');

const databaseUrl = process.env.TEST_DATABASE_URL;

test('carrier assignment and status changes roll back when audit-event insertion fails', {
  skip: !databaseUrl ? 'TEST_DATABASE_URL is not configured' : false
}, async t => {
  const pool = new Pool({ connectionString: databaseUrl, max: 4 });
  t.after(async () => pool.end());

  const probe = net.createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));

  const secret = 'shipping-atomic-test-secret-0123456789';
  const privateDocumentsDir=fs.mkdtempSync(path.join(os.tmpdir(),'elmagd-private-docs-'));
  t.after(()=>fs.rmSync(privateDocumentsDir,{recursive:true,force:true}));
  const child = spawn(process.execPath, [path.join(__dirname, '../src/server.js')], {
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      JWT_SECRET: secret,
      PGSSLMODE: 'disable',
      PRIVATE_DOCUMENTS_DIR: privateDocumentsDir,
      PORT: String(port)
    },
    stdio: 'ignore'
  });
  const base = `http://127.0.0.1:${port}`;
  t.after(async () => {
    child.kill('SIGTERM');
    await new Promise(resolve => {
      if (child.exitCode !== null) return resolve();
      child.once('exit', resolve);
      setTimeout(resolve, 3000);
    });
  });

  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) throw new Error('API process exited before ready');
    try {
      const response = await fetch(base + '/health');
      if (response.ok) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.ok(ready, 'API did not become ready');

  const request = async (url, method = 'GET', token = null, data = null, extra = {}) =>
    fetch(base + url, {
      method,
      headers: {
        ...(data ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...extra
      },
      ...(data ? { body: JSON.stringify(data) } : {})
    });

  const adminEmail = `shipping-admin-${crypto.randomUUID()}@example.test`;
  const adminPassword = 'Shipping-Atomic-Admin-2026!';
  const adminHash = await hashPassword(adminPassword);
  await pool.query(
    `INSERT INTO actors(kind,display_name,email,state,password_hash)
     VALUES('admin','Shipping Atomic Integration Admin',$1,'approved',$2)`,
    [adminEmail, adminHash]
  );
  const adminLogin = await request('/v1/auth/login', 'POST', null, {
    identity: adminEmail, password: adminPassword
  });
  assert.equal(adminLogin.status, 200);
  const admin = await adminLogin.json();

  const applyPartner = async (kind, label) => {
    const email = `shipping-${kind}-${crypto.randomUUID()}@example.test`;
    const password = 'Shipping-Partner-Password-2026!';
    const applicationResponse = await request('/v1/partners/applications', 'POST', null, {
      kind, display_name: `Shipping ${label}`, email, password
    });
    assert.equal(applicationResponse.status, 201);
    const application = await applicationResponse.json();
    assert.equal(application.application.verification_status,kind==='carrier'||kind==='courier'?'required':'not_required');
    const initialUploadToken=application.upload_token;
    if(label==='Carrier'){
      const failedTokenRecovery=await request(`/v1/partners/applications/${application.application.id}/upload-token`,'POST',null,{identity:email,password:'incorrect-password'});
      assert.equal(failedTokenRecovery.status,401);
    }
    const tokenRecovery=await request(`/v1/partners/applications/${application.application.id}/upload-token`,'POST',null,{identity:email,password});
    assert.equal(tokenRecovery.status,200);
    const recoveredToken=await tokenRecovery.json();
    assert.equal(recoveredToken.kind,kind);
    const revokedUploadToken=await request(`/v1/partners/applications/${application.application.id}/documents`,'POST',null,{document_type:'national_id',file_name:'old.pdf',file_base64:Buffer.from('%PDF-1.4\\nprivate test document\\n%%EOF').toString('base64')},{'x-application-upload-token':initialUploadToken});
    assert.equal(revokedUploadToken.status,403);
    application.upload_token=recoveredToken.upload_token;
    const wrongToken=await request(`/v1/partners/applications/${application.application.id}/documents`,'POST',null,{document_type:'national_id',file_name:'id.pdf',file_base64:Buffer.from('%PDF-1.4\\nprivate test document\\n%%EOF').toString('base64')},{'x-application-upload-token':'0'.repeat(64)});
    assert.equal(wrongToken.status,403);
    const requiredDocs=kind==='carrier'?['commercial_register','tax_card','representative_id']:['national_id','driving_license','vehicle_registration'];
    const uploaded=[];
    if(kind==='courier'){const expiredLicense=await request(`/v1/partners/applications/${application.application.id}/documents`,'POST',null,{document_type:'driving_license',expires_on:'2025-01-01',file_name:'expired.pdf',file_base64:Buffer.from('%PDF-1.4\\nprivate test document\\n%%EOF').toString('base64')},{'x-application-upload-token':application.upload_token});assert.equal(expiredLicense.status,400);assert.equal((await expiredLicense.json()).error,'document_already_expired');}
    for(const documentType of requiredDocs){
      const payload={document_type:documentType,expires_on:['driving_license','vehicle_registration'].includes(documentType)?'2027-12-31':null,file_name:documentType+'.pdf',file_base64:Buffer.from('%PDF-1.4\\nprivate test document\\n%%EOF').toString('base64')};
      const upload=await request(`/v1/partners/applications/${application.application.id}/documents`,'POST',null,payload,{'x-application-upload-token':application.upload_token});
      assert.equal(upload.status,201);
      uploaded.push((await upload.json()).document);
    }
    const adminDocuments=await request(`/v1/admin/partner-verification/${application.application.id}/documents`,'GET',admin.token);
    assert.equal(adminDocuments.status,200);
    const docs=(await adminDocuments.json()).documents;
    assert.equal(docs.length,requiredDocs.length);
    const licenseDoc=docs.find(x=>x.document_type==='driving_license');if(licenseDoc)assert.equal(String(licenseDoc.expires_on).slice(0,10),'2027-12-31');
    const prematureApproval=await request(`/v1/admin/actors/${application.application.id}/approve`,'POST',admin.token,{});
    assert.equal(prematureApproval.status,409);
    assert.equal((await prematureApproval.json()).error,'required_verification_documents_not_accepted_or_expired');
    const privateDownload=await request(`/v1/admin/partner-verification/${application.application.id}/documents/${docs[0].id}/download`,'GET',null);
    assert.equal(privateDownload.status,401);
    const authorizedDownload=await request(`/v1/admin/partner-verification/${application.application.id}/documents/${docs[0].id}/download`,'GET',admin.token);
    assert.equal(authorizedDownload.status,200);
    assert.equal(authorizedDownload.headers.get('cache-control'),'private, no-store');
    for(const doc of uploaded){
      const review=await request(`/v1/admin/partner-verification/${application.application.id}/documents/${doc.id}/review`,'POST',admin.token,{status:'accepted',note:'Verified in isolated integration test'});
      assert.equal(review.status,200);
    }
    const approval=await request(`/v1/admin/actors/${application.application.id}/approve`,'POST',admin.token,{});
    assert.equal(approval.status,200);
    assert.equal((await approval.json()).actor.verification_status,'verified');
    const login = await request('/v1/auth/login', 'POST', null, {
      identity: email, password
    });
    assert.equal(login.status, 200);
    return { actor: application.application, session: await login.json() };
  };

  const carrier = await applyPartner('carrier', 'Carrier');
  const courier = await applyPartner('courier', 'Courier');

  const secondCarrier = await applyPartner('carrier', 'Second Carrier');
  const customerEmail = `shipping-customer-${crypto.randomUUID()}@example.test`;
  const customerPassword = 'Shipping-Customer-Password-2026!';
  const customerHash = await hashPassword(customerPassword);
  await pool.query(`INSERT INTO actors(kind,display_name,email,state,password_hash) VALUES('customer','Shipping Quote Customer',$1,'active',$2)`,[customerEmail,customerHash]);
  const customerLogin = await request('/v1/auth/login','POST',null,{identity:customerEmail,password:customerPassword});
  assert.equal(customerLogin.status,200);
  const customer = await customerLogin.json();
  const expiredQuoteKey=`shipping-expired-quote-${crypto.randomUUID()}`;
  const expiredQuoteResponse=await request('/v1/shipping/quote-requests','POST',customer.token,{
    sender:{name:'Expired Sender',phone:'01000000000'},recipient:{name:'Expired Recipient',phone:'01100000000'},
    pickup:{label:'Expired Pickup'},destination:{label:'Expired Destination'},package_description:'Expired quote test package',cod_amount:0
  },{'Idempotency-Key':expiredQuoteKey});
  assert.equal(expiredQuoteResponse.status,201);
  const expiredQuote=(await expiredQuoteResponse.json()).request;
  assert.ok(new Date(expiredQuote.expires_at)>new Date());
  await pool.query(`UPDATE shipping_quote_requests SET expires_at=now()-interval '1 minute' WHERE id=$1`,[expiredQuote.id]);
  const expiredOffer=await request(`/v1/shipping/quote-requests/${expiredQuote.id}/offers`,'POST',carrier.session.token,{amount:25,note:'Late quote'});
  assert.equal(expiredOffer.status,409);
  assert.equal((await expiredOffer.json()).error,'shipping_quote_request_expired');
  const expiredCustomerList=await request('/v1/shipping/quote-requests/mine','GET',customer.token);
  assert.equal(expiredCustomerList.status,200);
  assert.equal((await expiredCustomerList.json()).requests.find(x=>x.id===expiredQuote.id).status,'expired');
  const expiredOfferCount=await pool.query(`SELECT count(*)::int AS count FROM shipping_quote_offers WHERE request_id=$1 AND status='offered'`,[expiredQuote.id]);
  assert.equal(expiredOfferCount.rows[0].count,0);
  const quoteRequestKey = `shipping-quote-${crypto.randomUUID()}`;
  const quoteRequestResponse = await request('/v1/shipping/quote-requests','POST',customer.token,{
    sender:{name:'Quote Sender',phone:'01000000000'},recipient:{name:'Quote Recipient',phone:'01100000000'},
    pickup:{label:'Test Pickup'},destination:{label:'Test Destination'},package_description:'Small boxed item',cod_amount:15
  },{'Idempotency-Key':quoteRequestKey});
  assert.equal(quoteRequestResponse.status,201);
  const quoteRequestRetry = await request('/v1/shipping/quote-requests','POST',customer.token,{sender:{name:'Quote Sender',phone:'01000000000'},recipient:{name:'Quote Recipient',phone:'01100000000'},pickup:{label:'Test Pickup'},destination:{label:'Test Destination'},package_description:'Small boxed item',cod_amount:15},{'Idempotency-Key':quoteRequestKey});
  assert.equal(quoteRequestRetry.status,201);
  assert.equal((await quoteRequestRetry.json()).request.id,(await quoteRequestResponse.clone().json()).request.id);
  const quoteRequest = (await quoteRequestResponse.json()).request;
  const openRequests = await request('/v1/carrier/shipping-quote-requests','GET',carrier.session.token);
  assert.equal(openRequests.status,200);
  assert.equal((await openRequests.json()).requests.some(x=>x.id===quoteRequest.id),true);
  const offerOne = await request(`/v1/shipping/quote-requests/${quoteRequest.id}/offers`,'POST',carrier.session.token,{amount:85,note:'توصيل خلال يوم عمل'});
  assert.equal(offerOne.status,201);
  const duplicateOffer = await request(`/v1/shipping/quote-requests/${quoteRequest.id}/offers`,'POST',carrier.session.token,{amount:80,note:'عرض مكرر'});
  assert.equal(duplicateOffer.status,409);
  const offerTwo = await request(`/v1/shipping/quote-requests/${quoteRequest.id}/offers`,'POST',secondCarrier.session.token,{amount:95,note:'توصيل عادي'});
  assert.equal(offerTwo.status,201);
  const customerQuotes = await request('/v1/shipping/quote-requests/mine','GET',customer.token);
  assert.equal(customerQuotes.status,200);
  assert.equal((await customerQuotes.json()).requests.find(x=>x.id===quoteRequest.id).offers.length,2);
  const award = await request(`/v1/shipping/quote-requests/${quoteRequest.id}/offers/${(await offerOne.json()).offer.id}/accept`,'POST',customer.token,{});
  assert.equal(award.status,201);
  const awardData = await award.json();
  assert.equal(Number(awardData.shipment.delivery_fee),85);
  const winningShipment = await pool.query('SELECT carrier_id,cod_amount,state FROM carrier_shipments WHERE id=$1',[awardData.shipment.id]);
  assert.equal(winningShipment.rows[0].carrier_id,carrier.actor.id);
  assert.equal(Number(winningShipment.rows[0].cod_amount),15);
  assert.equal(winningShipment.rows[0].state,'created');
  const offerStates = await pool.query('SELECT status FROM shipping_quote_offers WHERE request_id=$1 ORDER BY amount',[quoteRequest.id]);
  assert.deepEqual(offerStates.rows.map(x=>x.status),['accepted','declined']);
  const adminQuoteReport = await request('/v1/admin/shipping/quote-requests?status=awarded','GET',admin.token);
  assert.equal(adminQuoteReport.status,200);
  const adminQuoteRow=(await adminQuoteReport.json()).requests.find(x=>x.id===quoteRequest.id);
  assert.equal(adminQuoteRow.customer_name,'Shipping Quote Customer');
  assert.equal(adminQuoteRow.accepted_carrier,'Shipping Carrier');
  assert.equal(Number(adminQuoteRow.accepted_amount),85);
  assert.equal(adminQuoteRow.tracking_code,awardData.shipment.tracking_code);
  const disputeCreate=await request(`/v1/shipping/shipments/${awardData.shipment.id}/disputes`,'POST',customer.token,{category:'delay',subject:'Delivery delay review',description:'The delivery status needs clarification from the carrier.'});
  assert.equal(disputeCreate.status,201);
  const dispute=(await disputeCreate.json()).dispute;
  const unrelatedDispute=await request(`/v1/shipping/shipments/${awardData.shipment.id}/disputes`,'POST',secondCarrier.session.token,{category:'other',subject:'Unrelated shipment issue',description:'This account is not connected to the shipment.'});
  assert.equal(unrelatedDispute.status,404);
  const myDisputes=await request('/v1/shipping/disputes/mine','GET',customer.token);
  assert.equal(myDisputes.status,200);
  assert.equal((await myDisputes.json()).disputes.some(x=>x.id===dispute.id),true);
  const adminDisputes=await request('/v1/admin/shipping/disputes?status=open','GET',admin.token);
  assert.equal(adminDisputes.status,200);
  assert.equal((await adminDisputes.json()).disputes.some(x=>x.id===dispute.id),true);
  const disputeReview=await request(`/v1/admin/shipping/disputes/${dispute.id}/state`,'POST',admin.token,{status:'in_review',note:'Review started'});
  assert.equal(disputeReview.status,200);
  const disputeResolve=await request(`/v1/admin/shipping/disputes/${dispute.id}/state`,'POST',admin.token,{status:'resolved',note:'Carrier confirmed the updated delivery timeline.'});
  assert.equal(disputeResolve.status,200);
  assert.equal((await disputeResolve.json()).dispute.status,'resolved');
  const closedDisputeUpdate=await request(`/v1/admin/shipping/disputes/${dispute.id}/state`,'POST',admin.token,{status:'rejected',note:'Attempt to change final result'});
  assert.equal(closedDisputeUpdate.status,409);
  const disputeHistory=await pool.query('SELECT event_type,from_status,to_status FROM shipping_dispute_events WHERE dispute_id=$1 ORDER BY id',[dispute.id]);
  assert.deepEqual(disputeHistory.rows.map(x=>x.event_type),['opened','status_changed','status_changed']);
  assert.deepEqual(disputeHistory.rows.map(x=>x.to_status),['open','in_review','resolved']);
  const customerNotifications=await request('/v1/notifications','GET',customer.token);
  assert.equal(customerNotifications.status,200);
  assert.equal((await customerNotifications.json()).notifications.some(x=>x.event_type==='shipping.dispute_status_changed'&&x.record_id===awardData.shipment.id),true);



  const cancelRequestResponse = await request('/v1/shipping/quote-requests','POST',customer.token,{
    sender:{name:'Cancel Sender'},recipient:{name:'Cancel Recipient'},pickup:{label:'Test Pickup'},destination:{label:'Test Destination'},package_description:'Another small parcel',cod_amount:0
  },{'Idempotency-Key':`shipping-quote-cancel-${crypto.randomUUID()}`});
  assert.equal(cancelRequestResponse.status,201);
  const cancelRequest = (await cancelRequestResponse.json()).request;
  const pendingCancelOffer = await request(`/v1/shipping/quote-requests/${cancelRequest.id}/offers`,'POST',secondCarrier.session.token,{amount:70,note:'Offer to be cancelled'});
  assert.equal(pendingCancelOffer.status,201);
  const cancelled = await request(`/v1/shipping/quote-requests/${cancelRequest.id}/cancel`,'POST',customer.token,{});
  assert.equal(cancelled.status,200);
  const cancelledOfferState = await pool.query('SELECT status FROM shipping_quote_offers WHERE request_id=$1',[cancelRequest.id]);
  assert.equal(cancelledOfferState.rows[0].status,'declined');
  const cancelledOfferAgain = await request(`/v1/shipping/quote-requests/${cancelRequest.id}/offers`,'POST',carrier.session.token,{amount:75,note:'Too late'});
  assert.equal(cancelledOfferAgain.status,409);
  const secondAward = await request(`/v1/shipping/quote-requests/${quoteRequest.id}/offers/${(await offerTwo.json()).offer.id}/accept`,'POST',customer.token,{});
  assert.equal(secondAward.status,409);

  const setDispatch = async (available, zones, max = 2) => request(
    '/v1/courier/dispatch-profile', 'PATCH', courier.session.token,
    { available, service_zones: zones, max_active_shipments: max }
  );
  assert.equal((await setDispatch(true, ['test'], 2)).status, 200);
  const dispatchRead = await request('/v1/courier/dispatch-profile', 'GET', courier.session.token);
  assert.equal(dispatchRead.status, 200);
  assert.deepEqual((await dispatchRead.json()).dispatch.service_zones, ['test']);


  const commissionRate = await request('/v1/admin/commission-settings', 'POST', admin.token, {
    service_code: 'carrier_delivery', rate_percent: 10
  });
  assert.equal(commissionRate.status, 201);

  const shipmentPayload = {
    sender: { name: 'Test Sender' },
    recipient: { name: 'Test Recipient' },
    pickup: { label: 'Test Pickup' },
    destination: { label: 'Test Destination' },
    delivery_fee: 20,
    cod_amount: 0
  };
  const create = await request('/v1/carrier/shipments', 'POST', carrier.session.token,
    shipmentPayload, { 'Idempotency-Key': `shipping-atomic-${crypto.randomUUID()}` });
  assert.equal(create.status, 201);
  const shipment = (await create.json()).shipment;
  const companyList = await request('/v1/carrier/shipments/mine', 'GET', carrier.session.token);
  assert.equal(companyList.status, 200);
  const companyShipment = (await companyList.json()).shipments.find(x => x.id === shipment.id);
  assert.equal(companyShipment.pickup.label, 'Test Pickup');
  assert.equal(companyShipment.destination.label, 'Test Destination');
  assert.equal(Number(companyShipment.delivery_fee), 20);

  const installEventFailure = async () => {
    await pool.query(`CREATE OR REPLACE FUNCTION shipping_atomic_reject_event()
      RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.service_code='carrier_delivery'
          AND NEW.event_type IN ('shipment.courier_assigned','shipment.returned') THEN
          RAISE EXCEPTION 'shipping_atomic_forced_event_failure';
        END IF;
        RETURN NEW;
      END $$`);
    await pool.query(`CREATE TRIGGER shipping_atomic_reject_event
      BEFORE INSERT ON service_events
      FOR EACH ROW EXECUTE FUNCTION shipping_atomic_reject_event()`);
  };
  const removeEventFailure = async () => {
    await pool.query('DROP TRIGGER IF EXISTS shipping_atomic_reject_event ON service_events');
    await pool.query('DROP FUNCTION IF EXISTS shipping_atomic_reject_event()');
  };

  await installEventFailure();
  try {
    const failedAssignment = await request('/v1/carrier/shipments/assign', 'POST',
      carrier.session.token, { shipment_id: shipment.id, courier_id: courier.actor.id });
    assert.equal(failedAssignment.status, 500);
    const unchanged = await pool.query(
      'SELECT state,courier_id FROM carrier_shipments WHERE id=$1', [shipment.id]
    );
    assert.equal(unchanged.rows[0].state, 'created');
    assert.equal(unchanged.rows[0].courier_id, null);
  } finally {
    await removeEventFailure();
  }

  const carrierCannotAdvanceCourierWork = await request(
    `/v1/carrier/shipments/${shipment.id}/status`, 'POST', carrier.session.token,
    { state: 'picked_up' }
  );
  assert.equal(carrierCannotAdvanceCourierWork.status, 400);
  assert.equal((await carrierCannotAdvanceCourierWork.json()).error, 'invalid_state_for_role');

  assert.equal((await setDispatch(false, ['test'], 2)).status, 200);
  const unavailableAssign = await request('/v1/carrier/shipments/assign', 'POST',
    carrier.session.token, { shipment_id: shipment.id, courier_id: courier.actor.id });
  assert.equal(unavailableAssign.status, 409);
  assert.equal((await unavailableAssign.json()).error, 'courier_not_eligible');
  assert.equal((await setDispatch(true, ['test pickup'])).status, 200);
  const outOfZoneAssign = await request('/v1/carrier/shipments/assign', 'POST',
    carrier.session.token, { shipment_id: shipment.id, courier_id: courier.actor.id });
  assert.equal(outOfZoneAssign.status, 409);
  assert.equal((await setDispatch(true, ['test'], 2)).status, 200);
  const eligible = await request('/v1/carrier/couriers/eligible?pickup_zone=Test%20Pickup&destination_zone=Test%20Destination',
    'GET', carrier.session.token);
  assert.equal(eligible.status, 200);
  assert.equal((await eligible.json()).couriers.some(x => x.id === courier.actor.id), true);
  await pool.query(`UPDATE partner_verification_documents SET expires_on=CURRENT_DATE-1 WHERE actor_id=$1 AND document_type='driving_license'`,[courier.actor.id]);
  const expiredLicenceEligibility=await request('/v1/carrier/couriers/eligible?pickup_zone=Test%20Pickup&destination_zone=Test%20Destination','GET',carrier.session.token);
  assert.equal((await expiredLicenceEligibility.json()).couriers.some(x=>x.id===courier.actor.id),false);
  await pool.query(`UPDATE partner_verification_documents SET expires_on=CURRENT_DATE+365 WHERE actor_id=$1 AND document_type='driving_license'`,[courier.actor.id]);
  const renewedLicenceEligibility=await request('/v1/carrier/couriers/eligible?pickup_zone=Test%20Pickup&destination_zone=Test%20Destination','GET',carrier.session.token);
  assert.equal((await renewedLicenceEligibility.json()).couriers.some(x=>x.id===courier.actor.id),true);
  const assigned = await request('/v1/carrier/shipments/assign', 'POST',
    carrier.session.token, { shipment_id: shipment.id, courier_id: courier.actor.id });
  assert.equal(assigned.status, 200);
  const quoteShipmentAssign = await request('/v1/carrier/shipments/assign','POST',carrier.session.token,{shipment_id:awardData.shipment.id,courier_id:courier.actor.id});
  assert.equal(quoteShipmentAssign.status,200);
  const locationUpdate = await request(`/v1/courier/shipments/${awardData.shipment.id}/location`,'POST',courier.session.token,{latitude:29.98,longitude:31.13});
  assert.equal(locationUpdate.status,200);
  const customerLocation = await request(`/v1/shipping/shipments/${awardData.shipment.id}/location`,'GET',customer.token);
  assert.equal(customerLocation.status,200);
  assert.equal((await customerLocation.json()).location.latitude,'29.9800000');
  const carrierLocation = await request(`/v1/shipping/shipments/${awardData.shipment.id}/location`,'GET',carrier.session.token);
  assert.equal(carrierLocation.status,200);
  const foreignLocation = await request(`/v1/shipping/shipments/${awardData.shipment.id}/location`,'GET',secondCarrier.session.token);
  assert.equal(foreignLocation.status,404);
  const stopLocation = await request(`/v1/courier/shipments/${awardData.shipment.id}/location/stop`,'POST',courier.session.token,{});
  assert.equal(stopLocation.status,200);
  const stoppedLocation = await request(`/v1/shipping/shipments/${awardData.shipment.id}/location`,'GET',customer.token);
  assert.equal((await stoppedLocation.json()).location,null);
  const restartLocation = await request(`/v1/courier/shipments/${awardData.shipment.id}/location`,'POST',courier.session.token,{latitude:29.99,longitude:31.14});
  assert.equal(restartLocation.status,200);
  await pool.query("UPDATE shipping_delivery_locations SET location_at=now()-interval '3 minutes' WHERE shipment_id=$1",[awardData.shipment.id]);
  const staleLocation=await request(`/v1/shipping/shipments/${awardData.shipment.id}/location`,'GET',customer.token);
  const staleData=await staleLocation.json();
  assert.equal(staleData.sharing_enabled,false);
  assert.equal(staleData.location,null);
  const freshLocation=await request(`/v1/courier/shipments/${awardData.shipment.id}/location`,'POST',courier.session.token,{latitude:29.99,longitude:31.14});
  assert.equal(freshLocation.status,200);
  for(const state of ['picked_up','in_transit','delivered']){
    const update=await request(`/v1/carrier/shipments/${awardData.shipment.id}/status`,'POST',courier.session.token,{state});
    assert.equal(update.status,200,`quote shipment ${state}`);
  }
  const terminalLocation=await request(`/v1/shipping/shipments/${awardData.shipment.id}/location`,'GET',customer.token);
  const terminalData=await terminalLocation.json();
  assert.equal(terminalData.sharing_enabled,false);
  assert.equal(terminalData.location,null);
  const clearedCoordinates=await pool.query('SELECT latitude,longitude,sharing_enabled FROM shipping_delivery_locations WHERE shipment_id=$1',[awardData.shipment.id]);
  assert.equal(clearedCoordinates.rows[0].latitude,null);
  assert.equal(clearedCoordinates.rows[0].longitude,null);
  assert.equal(clearedCoordinates.rows[0].sharing_enabled,false);

  const companyAfterAssign = await request('/v1/carrier/shipments/mine', 'GET', carrier.session.token);
  const assignedRecord = (await companyAfterAssign.json()).shipments.find(x => x.id === shipment.id);
  assert.equal(assignedRecord.courier_name, courier.actor.display_name);
  const courierList = await request('/v1/courier/shipments/mine', 'GET', courier.session.token);
  assert.equal(courierList.status, 200);
  assert.equal((await courierList.json()).shipments.some(x => x.id === shipment.id), true);

  for (const state of ['picked_up', 'in_transit', 'delivered']) {
    const update = await request(`/v1/carrier/shipments/${shipment.id}/status`,
      'POST', courier.session.token, { state });
    assert.equal(update.status, 200, `shipment ${state}`);
    if (state === 'delivered') {
      const result = await update.json();
      assert.ok(result.commission);
      assert.equal(Number(result.commission.commission_amount), 2);
      const settlementCreate=await request('/v1/admin/shipping/settlements','POST',admin.token,{commission_ledger_id:result.commission.id});
      assert.equal(settlementCreate.status,201);
      const settlementData=await settlementCreate.json();
      assert.equal(settlementData.payment_processed,false);
      assert.equal(Number(settlementData.settlement.amount),18);
      const duplicateSettlement=await request('/v1/admin/shipping/settlements','POST',admin.token,{commission_ledger_id:result.commission.id});
      assert.equal(duplicateSettlement.status,409);
      const settlementPaid=await request(`/v1/admin/shipping/settlements/${settlementData.settlement.id}/state`,'POST',admin.token,{status:'paid',payment_reference:'BANK-TEST-0001',note:'External transfer reference recorded'});
      assert.equal(settlementPaid.status,200);
      assert.equal((await settlementPaid.json()).payment_processed,false);
      const settlementReport=await request('/v1/admin/shipping/settlements?status=paid','GET',admin.token);
      assert.equal(settlementReport.status,200);
      const savedSettlement=(await settlementReport.json()).settlements.find(x=>x.id===settlementData.settlement.id);
      assert.equal(savedSettlement.status,'paid');
      assert.equal(savedSettlement.payment_reference,'BANK-TEST-0001');
      const settlementEvents=await pool.query('SELECT event_type,to_status FROM shipping_settlement_events WHERE settlement_id=$1 ORDER BY id',[settlementData.settlement.id]);
      assert.deepEqual(settlementEvents.rows.map(x=>x.event_type),['prepared','marked_paid']);

    }
  }

  await installEventFailure();
  try {
    const failedReturn = await request(`/v1/carrier/shipments/${shipment.id}/status`,
      'POST', courier.session.token, { state: 'returned' });
    assert.equal(failedReturn.status, 500);
    const unchanged = await pool.query(
      'SELECT state FROM carrier_shipments WHERE id=$1', [shipment.id]
    );
    assert.equal(unchanged.rows[0].state, 'delivered');
  } finally {
    await removeEventFailure();
  }

  const tracking = await request(`/v1/track/${shipment.tracking_code}`);
  assert.equal(tracking.status, 200);
  assert.equal((await tracking.json()).tracking.state, 'delivered');

  await pool.query(`DELETE FROM service_commission_settings WHERE service_code='carrier_delivery'`);
  const noCommissionCreate = await request('/v1/carrier/shipments', 'POST', carrier.session.token,
    shipmentPayload, { 'Idempotency-Key': `shipping-no-commission-${crypto.randomUUID()}` });
  assert.equal(noCommissionCreate.status, 201);
  const noCommissionShipment = (await noCommissionCreate.json()).shipment;
  assert.equal(noCommissionShipment.tracking_code.length, 34);
  const noCommissionAssign = await request('/v1/carrier/shipments/assign', 'POST',
    carrier.session.token, { shipment_id: noCommissionShipment.id, courier_id: courier.actor.id });
  assert.equal(noCommissionAssign.status, 200);
  for (const state of ['picked_up', 'in_transit', 'delivered']) {
    const update = await request(`/v1/carrier/shipments/${noCommissionShipment.id}/status`,
      'POST', courier.session.token, { state });
    assert.equal(update.status, 200, `shipment without commission rate ${state}`);
    if (state === 'delivered') assert.equal((await update.json()).commission, null);
  }
  const persistedWithoutCommission = await pool.query(
    'SELECT state FROM carrier_shipments WHERE id=$1', [noCommissionShipment.id]
  );
  assert.equal(persistedWithoutCommission.rows[0].state, 'delivered');
});
