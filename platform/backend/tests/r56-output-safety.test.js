'use strict';const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const ui=fs.readFileSync(require('node:path').join(__dirname,'../public/admin-live.js'),'utf8');
test('open-trip datalist escapes dynamic values before innerHTML',()=>{assert.match(ui,/esc\(x\.id\)/);assert.match(ui,/esc\(x\.customer_name\|\|''\)/);assert.match(ui,/esc\(x\.state\)/);});
test('CSV export neutralizes spreadsheet formula prefixes',()=>{assert.match(ui,/\^\[=\+\\-@\]/);assert.match(ui,/value="'"\+value/);});
