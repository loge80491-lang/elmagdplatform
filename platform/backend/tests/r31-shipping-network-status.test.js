'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const app=fs.readFileSync(path.join(__dirname,'../public/shipping-app/app.js'),'utf8');

test('shipping PWA reflects browser connectivity instead of assuming an authenticated session is online',()=>{
  assert.match(app,/function updateConnectionStatus\\(\\)\\{\\$\\('connection'\\)\\.textContent=navigator\\.onLine\\?'متصل بالإنترنت':'غير متصل'/);
  assert.match(app,/function showWorkspace\\(on\\)[\\s\\S]*?updateConnectionStatus\\(\\)/);
  assert.match(app,/window\\.addEventListener\\('online',\\(\\)=>refresh\\(true\\)\\)/);
  assert.match(app,/window\\.addEventListener\\('online',updateConnectionStatus\\)/);
  assert.match(app,/window\\.addEventListener\\('offline',\\(\\)=>\\{updateConnectionStatus\\(\\);if\\(token\\)message\\('انقطع الاتصال بالإنترنت\\. ستعود مزامنة البيانات عند استعادة الاتصال\\.',true\\)\\}\\)/);
});
