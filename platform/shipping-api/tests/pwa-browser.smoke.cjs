'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../../backend/public');
const mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};

function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
      const relative = pathname.replace(/^\\/+/, '') + (pathname.endsWith('/') ? 'index.html' : '');
      const file = path.resolve(root, relative);
      if (!file.startsWith(root + path.sep) && file !== root) { res.writeHead(403).end(); return; }
      fs.readFile(file, (error, data) => {
        if (error) { res.writeHead(404).end('Not found'); return; }
        res.writeHead(200, {'content-type': mime[path.extname(file)] || 'application/octet-stream','cache-control':'no-store'});
        res.end(data);
      });
    });
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({server, origin:`http://127.0.0.1:${server.address().port}`}));
  });
}

(async () => {
  const {server, origin} = await startServer();
  const browser = await chromium.launch({headless:true});
  const failures = [];
  try {
    const page = await browser.newPage();
    page.on('pageerror', error => failures.push(error.message));
    await page.route('**/v1/**', route => route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({items:[],shipments:[],notifications:[],sessions:[],disputes:[],offers:[]})}));
    const cases = [
      {path:'/shipping-app/', title:'تطبيق المجد للشحن', selector:'#loginForm'},
      {path:'/shipping-app/quote.html', title:'طلب شحن وتسعير', selector:'#requestForm'},
      {path:'/shipping-app/track.html', title:'تتبع الشحنة', selector:'#trackingForm'},
      {path:'/shipping-app/admin-disputes.html', title:'إدارة نزاعات الشحن', selector:'#adminLoginForm'}
    ];
    for (const item of cases) {
      const response = await page.goto(origin + item.path, {waitUntil:'networkidle'});
      if (!response || !response.ok()) throw new Error(`HTTP load failed: ${item.path}`);
      await page.locator(item.selector).waitFor({state:'visible'});
      const rtl = await page.locator('html').getAttribute('dir');
      if (rtl !== 'rtl') throw new Error(`RTL direction missing: ${item.path}`);
      console.log(`PASS browser smoke: ${item.path}`);
    }
    await page.goto(origin + '/shipping-app/');
    await page.getByRole('button', {name:'طلب حساب'}).click();
    await page.locator('#signupForm').waitFor({state:'visible'});
    await page.locator('#signupForm').getByLabel('الاسم أو اسم الشركة').fill('اختبار المتصفح');
    await page.locator('#signupForm').getByLabel('كلمة المرور (12 حرفًا على الأقل)').fill('Browser-Test-Password-2026');
    const signupValid = await page.locator('#signupForm').evaluate(form => form.checkValidity());
    if (!signupValid) throw new Error('Signup form validity check failed');
    await page.goto(origin + '/shipping-app/quote.html');
    const quoteValid = await page.locator('#requestForm').evaluate(form => form.checkValidity());
    if (quoteValid) throw new Error('Empty quote form should be invalid');
    await page.goto(origin + '/shipping-app/track.html');
    const trackValid = await page.locator('#trackingForm').evaluate(form => form.checkValidity());
    if (trackValid) throw new Error('Empty tracking form should be invalid');
    if (failures.length) throw new Error('Browser runtime errors: ' + failures.join(' | '));
    console.log('PASS browser smoke: navigation, page scripts, RTL, signup interaction and required-form validation (4 PWA pages).');
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
