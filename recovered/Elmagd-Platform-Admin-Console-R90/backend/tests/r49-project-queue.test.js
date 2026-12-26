'use strict';const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const ui=fs.readFileSync(require('node:path').join(__dirname,'../public/admin-live.js'),'utf8');
test('admin project queue displays descriptions',()=>{assert.match(ui,/esc\(x\.description\)/);});
test('project action options depend on current state and closed states have no action',()=>{assert.match(ui,/const transitions=\{requested:/);assert.match(ui,/const opts=transitions\[x\.state\]\|\|\[\]/);assert.match(ui,/opts\.length\?/);});
