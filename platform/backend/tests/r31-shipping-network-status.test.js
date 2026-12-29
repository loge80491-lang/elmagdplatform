'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const app=fs.readFileSync(path.join(__dirname,'../public/shipping-app/app.js'),'utf8');

test('shipping PWA reflects browser connectivity and handles reconnect events',()=>{
  assert.ok(app.includes("function updateConnectionStatus(){const online=navigator.onLine;"));
  assert.ok(app.includes("online?(refreshStale?'متصل — البيانات تحتاج تحديثًا':'متصل بالإنترنت'):'غير متصل'"));
  assert.ok(app.includes("$('connection').classList.toggle('stale',online&&refreshStale)"));
  assert.ok(app.includes("function showWorkspace(on){$('auth').hidden=on;$('workspace').hidden=!on;$('logout').hidden=!on;updateConnectionStatus()}"));
  assert.ok(app.includes("window.addEventListener('online',()=>refresh(true))"));
  assert.ok(app.includes("window.addEventListener('online',updateConnectionStatus)"));
  assert.ok(app.includes("window.addEventListener('offline',()=>{updateConnectionStatus();if(token)message('انقطع الاتصال بالإنترنت. ستعود مزامنة البيانات عند استعادة الاتصال.',true)})"));
  assert.ok(app.includes("refreshStale=true;updateConnectionStatus()"));
  assert.ok(app.includes("refreshStale=false;updateConnectionStatus()"));
  assert.ok(app.includes("actor=d.actor;token=d.token;refreshStale=false;"));
});
