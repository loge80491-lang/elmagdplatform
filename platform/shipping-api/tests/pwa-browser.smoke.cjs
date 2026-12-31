'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {Client} = require('pg');
const {chromium} = require('playwright');

const apiPort = Number(process.env.SHIPPING_PWA_API_TEST_PORT || 18766);
const apiOrigin = `http://127.0.0.1:${apiPort}`;
const publicRoot = path.resolve(__dirname, '../../backend/public');
const privateDocumentsDir = path.join(os.tmpdir(), `shipping-pwa-browser-docs-${process.pid}`);
const password = 'Shipping-PWA-Browser-Password-2026!';
const suffix = String(process.pid).padStart(9, '0').slice(-9);
const carrierPhone = `+2010${suffix}`;
const adminPhone = `+2011${suffix}`;
const courierPhone = `+2012${suffix}`;
const carrierEmail = `pwa-carrier-${process.pid}@example.test`;
const adminEmail = `pwa-admin-${process.pid}@example.test`;
const courierEmail = `pwa-courier-${process.pid}@example.test`;
const mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};

const api = spawn(process.execPath, [path.resolve(__dirname, '../src/server.js')], {
  env: {...process.env, PORT:String(apiPort), SESSION_TOKEN_PEPPER:'ci-shipping-session-pepper-32-characters-minimum', PGSSLMODE:'disable', PRIVATE_DOCUMENTS_DIR:privateDocumentsDir},
  stdio:['ignore','pipe','pipe']
});
let apiOutput='';
api.stdout.on('data',chunk=>{apiOutput+=chunk.toString()});
api.stderr.on('data',chunk=>{apiOutput+=chunk.toString()});

async function waitForApi() {
  for(let attempt=0;attempt<60;attempt++) {
    if(api.exitCode!==null) throw new Error(`Shipping API exited early: ${apiOutput}`);
    try { const response=await fetch(apiOrigin+'/healthz'); if(response.status===200)return; } catch (_) {}
    await new Promise(resolve=>setTimeout(resolve,200));
  }
  throw new Error(`Shipping API did not become ready: ${apiOutput}`);
}

async function seedBrowserActors() {
  const db=new Client({connectionString:process.env.DATABASE_URL,ssl:false});
  await db.connect();
  try {
    const salt=crypto.randomBytes(16);
    const derived=crypto.scryptSync(password,salt,64);
    const encodedPassword=`scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
    await db.query(`
      INSERT INTO shipping.operators(role,display_name,phone_e164,email,password_hash,status)
      VALUES
      ('carrier','PWA Browser Test Carrier',$1,$2,$3,'approved'),
      ('shipping_admin','PWA Browser Test Admin',$4,$5,$3,'approved'),
      ('courier','PWA Browser Test Courier',$6,$7,$3,'approved')
    `,[carrierPhone,carrierEmail,encodedPassword,adminPhone,adminEmail,courierPhone,courierEmail]);
    await db.query(`
      INSERT INTO shipping.dispatch_profiles(operator_id,available,max_active_shipments,service_zones)
      SELECT id,true,3,ARRAY['الجيزة','القاهرة'] FROM shipping.operators WHERE phone_e164=$1
    `,[courierPhone]);
  } finally { await db.end(); }
}

function startWebServer() {
  return new Promise((resolve,reject)=>{
    const server=http.createServer((req,res)=>{
      const pathname=new URL(req.url,'http://shipping-pwa.local').pathname;
      if(pathname.startsWith('/v1/')||pathname==='/healthz') {
        const headers={...req.headers}; delete headers.host;
        const upstream=http.request({hostname:'127.0.0.1',port:apiPort,path:req.url,method:req.method,headers},response=>{
          res.writeHead(response.statusCode||502,response.headers); response.pipe(res);
        });
        upstream.on('error',error=>{
          if(!res.headersSent)res.writeHead(502,{'content-type':'application/json'});
          res.end(JSON.stringify({error:'api_proxy_failed',message:error.message}));
        });
        req.pipe(upstream); return;
      }
      const relative=pathname.split('/').filter(Boolean).join('/')+(pathname.endsWith('/')?'/index.html':'');
      const file=path.resolve(publicRoot,relative||'index.html');
      if(!file.startsWith(publicRoot+path.sep)){res.writeHead(403).end('Forbidden');return;}
      fs.readFile(file,(error,bytes)=>{
        if(error){res.writeHead(404).end('Not found');return;}
        res.writeHead(200,{'content-type':mime[path.extname(file)]||'application/octet-stream','cache-control':'no-store'});
        res.end(bytes);
      });
    });
    server.once('error',reject);
    server.listen(0,'127.0.0.1',()=>resolve({server,origin:`http://127.0.0.1:${server.address().port}`}));
  });
}

async function main() {
  let webServer,browser;
  try {
    fs.mkdirSync(privateDocumentsDir,{recursive:true,mode:0o700});
    await waitForApi();
    await seedBrowserActors();
    webServer=await startWebServer();
    browser=await chromium.launch({headless:true});
    const page=await browser.newPage();
    const pageErrors=[],apiRequests=[];
    page.on('pageerror',error=>pageErrors.push(error.message));
    page.on('request',request=>{
      const url=new URL(request.url());
      if(url.pathname.startsWith('/v1/'))apiRequests.push(request.method()+' '+url.pathname);
    });

    await page.goto(webServer.origin+'/shipping-app/',{waitUntil:'networkidle'});
    await page.locator('#identity').fill(carrierPhone);
    await page.locator('#password').fill(password);
    await page.locator('#loginForm button').click();
    await page.locator('#workspace').waitFor({state:'visible'});
    await page.locator('#workspaceNav [data-nav-target="carrierCreate"]').click();
    await page.locator('#shipmentForm [name="sender_name"]').fill('مرسل اختبار');
    await page.locator('#shipmentForm [name="recipient_name"]').fill('مستلم اختبار');
    await page.locator('#shipmentForm [name="pickup"]').fill('الجيزة');
    await page.locator('#shipmentForm [name="destination"]').fill('القاهرة');
    await page.locator('#shipmentForm [name="package_description"]').fill('طرد اختبار متصفح حقيقي');
    const createResponsePromise=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/v1/carrier/shipments');
    await page.locator('#shipmentForm button').click();
    const createResponse=await createResponsePromise;
    assert.equal(createResponse.status(),201,'Carrier shipment form did not receive HTTP 201');
    const createBody=await createResponse.json();
    const trackingCode=createBody.shipment?.tracking_code;
    assert.match(trackingCode||'',/^MG[A-F0-9]{24}$/,'Main PWA API did not return a valid tracking code');
    await page.locator('#shipments').getByText(trackingCode,{exact:true}).waitFor({state:'visible'});
    assert.ok((await page.locator('#shipments').textContent()).includes(trackingCode),'Created shipment was not rendered in the PWA list');
    console.log('PASS live API browser journey: carrier login, dashboard refresh, shipment creation');

    const courierSelect=page.locator('#shipments [data-courier-for]').first();
    await courierSelect.locator('option').nth(1).waitFor({state:'attached'});
    await courierSelect.selectOption({index:1});
    const assignmentResponsePromise=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/v1/carrier/shipments/assign');
    await page.locator('#shipments [data-assign]').first().click();
    const assignmentResponse=await assignmentResponsePromise;
    assert.equal(assignmentResponse.status(),200,'Carrier PWA did not assign the shipment');
    await page.locator('#shipments').getByText('المندوب: PWA Browser Test Courier',{exact:false}).waitFor({state:'visible'});
    console.log('PASS live API browser journey: carrier assigns shipment to eligible courier');

    const logoutResponsePromise=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/v1/auth/logout');
    await page.locator('#logout').click();
    const logoutResponse=await logoutResponsePromise;
    assert.equal(logoutResponse.status(),200,'Carrier PWA logout did not complete before courier login');
    await page.locator('#auth').waitFor({state:'visible'});
    await page.waitForFunction(()=>document.querySelector('#identity')?.value===''&&document.querySelector('#password')?.value==='');
    await page.locator('#identity').fill(courierPhone);
    await page.locator('#password').fill(password);
    const courierLoginResponsePromise=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/v1/auth/login');
    await page.locator('#loginForm button').click();
    const courierLoginResponse=await courierLoginResponsePromise;
    assert.equal(courierLoginResponse.status(),200,'Courier login failed: '+(await courierLoginResponse.text()));
    await page.locator('#workspace').waitFor({state:'visible'});
    await page.locator('#shipments [data-status="picked_up"]').waitFor({state:'visible'});
    for (const [state,label] of [['picked_up','تم استلام الشحنة'],['in_transit','الشحنة في الطريق'],['delivered','تم تسليم الشحنة']]) {
      const statusResponsePromise=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname.endsWith('/status'));
      await page.locator('#shipments [data-status="'+state+'"]').click();
      const statusResponse=await statusResponsePromise;
      assert.equal(statusResponse.status(),200,'Courier PWA status transition failed: '+state);
      if(state!=='delivered') await page.locator('#shipments [data-status="'+(state==='picked_up'?'in_transit':'delivered')+'"]').waitFor({state:'visible'});
    }
    assert.match(await page.locator('#shipments').textContent(),/تم التسليم/);
    console.log('PASS live API browser journey: courier login and shipment lifecycle through delivered');

    await page.goto(webServer.origin+'/shipping-app/track.html?code='+encodeURIComponent(trackingCode),{waitUntil:'networkidle'});
    await page.locator('#trackingResult:not([hidden])').waitFor({state:'visible'});
    assert.equal(await page.locator('#trackingNumber').textContent(),trackingCode);
    assert.match(await page.locator('#trackingState').textContent(),/تم التسليم/,'Public tracking should show the final delivered state after the courier lifecycle');
    console.log('PASS live API browser journey: public tracking of the created shipment');

    await page.goto(webServer.origin+'/shipping-app/quote.html',{waitUntil:'networkidle'});
    await page.locator('#requestForm [name="senderName"]').fill('مرسل عرض سعر');
    await page.locator('#requestForm [name="senderPhone"]').fill('+201000000001');
    await page.locator('#requestForm [name="recipientName"]').fill('مستلم عرض سعر');
    await page.locator('#requestForm [name="recipientPhone"]').fill('+201000000002');
    await page.locator('#requestForm [name="pickup"]').fill('الجيزة');
    await page.locator('#requestForm [name="destination"]').fill('القاهرة');
    await page.locator('#requestForm [name="packageDescription"]').fill('طلب تسعير من اختبار المتصفح');
    await page.locator('#requestForm #submitRequest').click();
    await page.locator('#createdAccess:not(.hidden)').waitFor({state:'visible'});
    const quoteId=await page.locator('#createdRequestId').inputValue();
    const quoteToken=await page.locator('#createdToken').inputValue();
    assert.match(quoteId,/^[0-9a-f-]{36}$/i);
    assert.match(quoteToken,/^[A-Za-z0-9_-]{40,60}$/);
    assert.match(await page.locator('#requestMessage').textContent(),/تم إرسال طلب التسعير بنجاح/);
    console.log('PASS live API browser journey: guest quote request and private access credentials');

    // Carrier PWA: publish a quote offer for the guest request using the real authenticated route.
    await page.goto(webServer.origin+'/shipping-app/',{waitUntil:'networkidle'});
    await page.locator('#identity').fill(carrierPhone);
    await page.locator('#password').fill(password);
    await page.locator('#loginForm button').click();
    await page.locator('#workspace').waitFor({state:'visible'});
    await page.locator('#workspaceNav [data-nav-target="shippingQuotes"]').click();
    await page.locator('#quoteRequestId option[value="'+quoteId+'"]').waitFor({state:'attached'});
    await page.locator('#quoteRequestId').selectOption(quoteId);
    await page.locator('#quoteOfferAmount').fill('125.50');
    await page.locator('#quoteOfferNote').fill('توصيل خلال يوم عمل من اختبار المتصفح');
    const offerResponsePromise=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/v1/shipping/quote-requests/'+quoteId+'/offers');
    await page.locator('#quoteOfferForm button').click();
    const offerResponse=await offerResponsePromise;
    assert.equal(offerResponse.status(),201,'Carrier PWA did not publish the quote offer');
    console.log('PASS live API browser journey: carrier publishes a quote offer');

    // Customer quote PWA: retrieve the offer with its private token and accept it.
    await page.goto(webServer.origin+'/shipping-app/quote.html',{waitUntil:'networkidle'});
    await page.locator('#lookupRequestId').fill(quoteId);
    await page.locator('#lookupToken').fill(quoteToken);
    await page.locator('#lookupButton').click();
    await page.locator('#offers button').filter({hasText:'قبول العرض وإنشاء الشحنة'}).waitFor({state:'visible'});
    page.once('dialog',dialog=>dialog.accept());
    const acceptResponsePromise=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/v1/customer/quote-requests/'+quoteId+'/accept');
    await page.locator('#offers button').click();
    const acceptResponse=await acceptResponsePromise;
    assert.equal(acceptResponse.status(),201,'Customer quote page did not accept the offer');
    const acceptedBody=await acceptResponse.json();
    const acceptedTrackingCode=acceptedBody.shipment?.tracking_code;
    assert.match(acceptedTrackingCode||'',/^MG[A-F0-9]{24}$/,'Accepted quote did not create a shipment');
    await page.locator('#lookupMessage').filter({hasText:'تم قبول العرض وإنشاء الشحنة'}).waitFor({state:'visible'});
    console.log('PASS live API browser journey: customer retrieves offer, accepts it and creates shipment');

    await page.goto(webServer.origin+'/shipping-app/track.html?code='+encodeURIComponent(acceptedTrackingCode),{waitUntil:'networkidle'});
    await page.locator('#trackingResult:not([hidden])').waitFor({state:'visible'});
    assert.equal(await page.locator('#trackingNumber').textContent(),acceptedTrackingCode);
    console.log('PASS live API browser journey: tracking page reads quote-created shipment');

    // Partner application and private document uploads use the real public PWA form.
    await page.goto(webServer.origin+'/shipping-app/',{waitUntil:'networkidle'});
    await page.locator('[data-tab="signup"]').click();
    const partnerPhone='+2013'+suffix;
    await page.locator('#signupForm [name="kind"]').selectOption('carrier');
    await page.locator('#signupForm [name="display_name"]').fill('PWA Browser Test Partner');
    await page.locator('#signupForm [name="phone_e164"]').fill(partnerPhone);
    await page.locator('#signupForm [name="email"]').fill('pwa-partner-'+process.pid+'@example.test');
    await page.locator('#signupForm [name="password"]').fill(password);
    const partnerResponsePromise=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/v1/partners/applications');
    await page.locator('#signupForm button').click();
    const partnerResponse=await partnerResponsePromise;
    assert.equal(partnerResponse.status(),201,'PWA partner application was not created');
    // The fetch response can resolve before the signup submit handler finishes
    // revealing the private-document section; wait for the UI state transition.
    await page.locator('#applicationDocuments').waitFor({state:'visible'});
    await page.locator('#signupForm').waitFor({state:'hidden'});
    const partnerBody=await partnerResponse.json();
    const partnerId=partnerBody.application.id;
    const tinyPng=Buffer.from([137,80,78,71,13,10,26,10,0]);
    for (const [documentType,fileName] of [['commercial_register','register.png'],['tax_card','tax.png'],['representative_id','representative.png']]) {
      await page.locator('#applicationDocumentType').selectOption(documentType);
      await page.locator('#applicationDocumentFile').setInputFiles({name:fileName,mimeType:'image/png',buffer:tinyPng});
      const uploadResponsePromise=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/v1/partners/applications/'+partnerId+'/documents');
      await page.locator('#applicationDocumentForm button').click();
      const uploadResponse=await uploadResponsePromise;
      assert.equal(uploadResponse.status(),201,'PWA private partner document upload failed: '+documentType);
    }
    console.log('PASS live API browser journey: partner application and three private document uploads');

    await page.goto(webServer.origin+'/shipping-app/admin-disputes.html',{waitUntil:'networkidle'});
    await page.locator('#adminIdentityInput').fill(adminPhone);
    await page.locator('#adminPassword').fill(password);
    const adminLoginResponsePromise=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/v1/auth/login');
    await page.locator('#adminLoginForm button[type="submit"]').click();
    const adminLoginResponse=await adminLoginResponsePromise;
    assert.equal(adminLoginResponse.status(),200);
    const adminLoginBody=await adminLoginResponse.json();
    await page.locator('#adminWorkspace').waitFor({state:'visible'});
    await page.locator('#adminNotice').filter({hasText:'تم تحديث القائمة'}).waitFor({state:'visible'});
    const adminPartnerReview=await page.evaluate(async ({partnerId,token})=>{
      const headers={'content-type':'application/json',authorization:'Bearer '+token};
      const docs=await fetch('/v1/admin/partners/'+partnerId+'/documents',{headers});
      if(!docs.ok) return {status:docs.status,stage:'list-documents'};
      const data=await docs.json();
      if(data.documents.length!==3) return {status:500,stage:'document-count',count:data.documents.length};
      for(const doc of data.documents){
        const review=await fetch('/v1/admin/partners/'+partnerId+'/documents/'+doc.id+'/review',{method:'POST',headers,body:JSON.stringify({decision:'accepted',note:'Browser CI document review'})});
        if(!review.ok) return {status:review.status,stage:'review-document'};
      }
      const approval=await fetch('/v1/admin/partners/'+partnerId+'/review',{method:'POST',headers,body:JSON.stringify({decision:'approve',note:'Browser CI partner approval after document review'})});
      return {status:approval.status,body:await approval.json()};
    },{partnerId,token:adminLoginBody.token});
    assert.equal(adminPartnerReview.status,200,'Admin PWA session could not review and approve partner documents');
    assert.equal(adminPartnerReview.body.status,'approved');
    console.log('PASS live API browser journey: admin reviews partner documents and approves application');
    assert.ok(apiRequests.some(item=>item==='POST /v1/auth/login'));
    assert.ok(apiRequests.some(item=>item==='GET /v1/tracking/'+trackingCode));
    assert.ok(apiRequests.some(item=>item==='POST /v1/customer/quote-requests'));
    assert.ok(apiRequests.some(item=>item==='POST /v1/shipping/quote-requests/'+quoteId+'/offers'));
    assert.ok(apiRequests.some(item=>item==='POST /v1/customer/quote-requests/'+quoteId+'/accept'));
    assert.ok(apiRequests.some(item=>item==='GET /v1/tracking/'+acceptedTrackingCode));
    assert.ok(apiRequests.some(item=>item==='GET /v1/admin/disputes'));
    assert.equal(pageErrors.length,0,'Browser runtime errors: '+pageErrors.join(' | '));
    console.log('PASS live API browser journey: shipping-admin login and dispute-list read');
    console.log('PASS live API browser smoke: four PWA pages completed eleven browser-to-API journeys, including partner document review and courier dispatch lifecycle against PostgreSQL without API stubs.');
  } finally {
    if(browser)await browser.close();
    if(webServer)await new Promise(resolve=>webServer.server.close(resolve));
    if(api.exitCode===null) {
      api.kill('SIGTERM');
      await new Promise(resolve=>{
        const timeout=setTimeout(resolve,5000);
        api.once('exit',()=>{clearTimeout(timeout);resolve()});
      });
    }
    fs.rmSync(privateDocumentsDir,{recursive:true,force:true});
  }
}
main().catch(error=>{process.stderr.write((error.stack||String(error))+'\n');process.exitCode=1});
