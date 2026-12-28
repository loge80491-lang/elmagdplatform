'use strict';const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const root=path.join(__dirname,'..');const src=fs.readFileSync(path.join(root,'src/server.js'),'utf8');const ui=fs.readFileSync(path.join(root,'public/track.js'),'utf8');const html=fs.readFileSync(path.join(root,'public/track.html'),'utf8');
test('tracking page is served from explicit static allowlist',()=>{assert.match(src,/\/track':'track\.html'/);});
test('tracking page calls public tracking endpoint and renders timestamps',()=>{assert.match(ui,/v1\/track/);assert.match(ui,/updated_at/);assert.match(ui,/delivered_at/);});
test('tracking response does not request private address or contact fields',()=>{const i=src.indexOf("if(method==='GET' && track)");const block=src.slice(i,i+500);assert.match(block,/SELECT tracking_code,state,created_at,updated_at,delivered_at/);assert.doesNotMatch(block,/sender|recipient|pickup|destination/);assert.match(html,/تتبع شحنتك/);});

test('tracking codes use a 128-bit random token to resist enumeration',()=>{assert.match(src,/randomBytes\(16\)/);});

test('public tracking is rate limited and responses are not cached',()=>{assert.match(src,/public_tracking',60,60\\*1000/);assert.match(src,/cache-control':'no-store'/);});
