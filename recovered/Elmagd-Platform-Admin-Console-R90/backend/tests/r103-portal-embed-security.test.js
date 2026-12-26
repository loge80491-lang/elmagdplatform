'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const server=fs.readFileSync(path.join(__dirname,'..','src','server.js'),'utf8');

test('mobility portal embedding is restricted to the official Elmagdeg origins',()=>{
  assert.match(server,/frame-ancestors https:\/\/elmagdeg\.com https:\/\/www\.elmagdeg\.com/);
  assert.doesNotMatch(server,/x-frame-options','DENY/);
  assert.doesNotMatch(server,/frame-ancestors [^;]*\*/);
});
