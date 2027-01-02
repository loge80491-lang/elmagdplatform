'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..', '..');
const rate = fs.readFileSync(path.join(root, 'backend/src/rate-limit.js'), 'utf8');
const render = fs.readFileSync(path.join(root, 'render.yaml'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'RELEASE_MANIFEST.json'), 'utf8'));
test('rate limiter does not consume client-controlled forwarded headers', () => {
  assert.doesNotMatch(rate, /x-forwarded-for|TRUST_PROXY|cf-connecting-ip/i);
  assert.match(rate, /req\.socket\?\.remoteAddress/);
});
test('Render Blueprint does not enable unverified forwarded-header trust', () => {
  assert.doesNotMatch(render, /TRUST_PROXY/);
});
test('current release manifest retains the R71 proxy security limitation', () => {
  assert.ok(['R71', 'R72', 'R73', 'R75', 'R76', 'R77', 'R78', 'R79', 'R80', 'R81', 'R82', 'R83', 'R84', 'R85', 'R86', 'R87', 'R88', 'R90'].includes(manifest.release));
  assert.match(manifest.security_notes.join(' '), /not used for rate-limit identity/i);
});
