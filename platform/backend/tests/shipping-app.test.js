'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const server=fs.readFileSync(path.join(root,'src/server.js'),'utf8');
const html=fs.readFileSync(path.join(root,'public/shipping-app/index.html'),'utf8');
const app=fs.readFileSync(path.join(root,'public/shipping-app/app.js'),'utf8');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'public/shipping-app/manifest.webmanifest'),'utf8'));
const worker=fs.readFileSync(path.join(root,'public/shipping-app/sw.js'),'utf8');

test('dedicated shipping app assets are served through the explicit static allowlist',()=>{
  for(const route of ['/shipping-app/','/shipping-app/app.js','/shipping-app/app.css','/shipping-app/manifest.webmanifest','/shipping-app/sw.js','/shipping-app/icon.svg'])assert.ok(server.includes(route),`missing static route ${route}`);
});
test('shipping PWA manifest is Arabic RTL and scoped to the shipping app',()=>{
  assert.equal(manifest.lang,'ar');assert.equal(manifest.dir,'rtl');assert.equal(manifest.display,'standalone');assert.equal(manifest.scope,'/shipping-app/');assert.equal(manifest.start_url,'/shipping-app/');
  assert.match(html,/lang="ar" dir="rtl"/);assert.match(html,/rel="manifest"/);
});
test('shipping app supports carrier and courier workflows only',()=>{
  assert.match(app,/\['carrier','courier'\]/);assert.match(app,/\/v1\/carrier\/shipments/);assert.match(app,/\/v1\/courier\/shipments\/mine/);assert.match(app,/\/v1\/courier\/orders\/mine/);assert.match(app,/\/v1\/marketplace\/orders\//);assert.match(app,/\/v1\/carrier\/shipments\/assign/);assert.match(app,/\/v1\/carrier\/couriers\/eligible/);assert.match(app,/couriersByShipment/);assert.match(app,/Idempotency-Key/);
});
test('pending partner accounts are kept out of the active workspace until approved',()=>{
  assert.match(app,/d\.actor\?\.state!==\x27approved\x27/);
  assert.match(app,/account_not_approved/);
});
test('shipment cards open the public tracker with the selected tracking code',()=>{
  assert.match(app,/track\?code=.*encodeURIComponent\(s\.tracking_code\)/);
  const tracker=fs.readFileSync(path.join(root,'public/track.js'),'utf8');
  assert.match(tracker,/URLSearchParams\(window\.location\.search\)/);
  assert.match(tracker,/requestSubmit\(\)/);
});
test('shipping app keeps bearer token in memory and does not persist private API data offline',()=>{
  assert.doesNotMatch(app,/localStorage|sessionStorage/);
  assert.match(worker,/url\.pathname\.startsWith\('\/v1\/'\)/);
  assert.match(worker,/if\(request\.method!=='GET'/);
});

test('courier dispatch profile controls are available and wired to the API',()=>{
  assert.match(html,/id="courierProfile"/);
  assert.match(html,/id="dispatchAvailable"/);
  assert.match(html,/id="dispatchZones"/);
  assert.match(html,/id="dispatchCapacity"/);
  assert.match(app,/\/v1\/courier\/dispatch-profile/);
  assert.match(app,/loadDispatchProfile/);
  assert.match(html,/id="shippingQuotes"/);
  assert.match(html,/id="quoteOfferForm"/);
  assert.match(app,/renderShippingQuotes/);
  assert.match(app,/watchPosition/);
  assert.match(app,/location\/stop/);
  assert.match(app,/data-view-location/);
  assert.match(app,/data-shipping-dispute/);
  assert.match(app,/v1\/shipping\/shipments\//);
  assert.match(app,/\/v1\/shipping\/quote-requests\//);

  assert.match(server,/\/v1\/carrier\/couriers\/eligible/);
});

test('shipping partner application uploads private documents before admin approval',()=>{
  assert.match(html,/id="applicationDocuments"/);
  assert.match(html,/id="applicationDocumentType"/);
  assert.match(html,/id="applicationDocumentFile"/);
  assert.match(app,/applicationUploadToken/);
  assert.match(app,/x-application-upload-token/);
  assert.match(app,/file_base64/);
  assert.match(server,/required_verification_documents_not_accepted/);
});

test('courier document upload requires valid licence expiry dates',()=>{
  assert.match(html,/id="applicationDocumentExpiry"/);
  assert.match(app,/expires_on/);
  assert.match(app,/driving_license/);
  assert.match(server,/document_already_expired/);
  assert.match(server,/expires_on<=CURRENT_DATE/);
});

test('shipping app refreshes shipment updates and notifications while foregrounded without overlapping requests',()=>{
  assert.match(app,/refreshInFlight/);
  assert.match(app,/setInterval\(\(\)=>\{if\(document\.visibilityState==='visible'&&navigator\.onLine\)refresh\(true\)\},30000\)/);
  assert.match(app,/addEventListener\('online',\(\)=>refresh\(true\)\)/);
  assert.match(app,/addEventListener\('visibilitychange'/);
  assert.match(app,/notifications/);
});

test('pending partner document upload can be resumed securely after a page refresh',()=>{
  assert.match(html,/id="resumeApplicationForm"/);
  assert.match(html,/id="resumeApplicationId"/);
  assert.match(app,/resumeApplicationForm/);
  assert.match(app,/upload-token/);
  assert.match(app,/resumeApplicationIdentity/);
  assert.match(server,/partner_upload_token/);
});
