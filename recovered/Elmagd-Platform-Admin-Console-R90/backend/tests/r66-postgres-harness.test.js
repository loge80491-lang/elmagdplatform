'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, 'postgres.integration.test.js'), 'utf8');

test('PostgreSQL integration helpers are declared before first use', () => {
  const requestDeclaration = source.indexOf('const request=async');
  const partnerDeclaration = source.indexOf('const applyPartner=async');
  const firstPartnerCall = source.indexOf("applyPartner('captain','Captain')");
  const firstRequestCall = source.indexOf("request('/v1/mobility/trips'");
  assert.ok(requestDeclaration >= 0 && partnerDeclaration >= 0);
  assert.ok(requestDeclaration < firstRequestCall, 'request helper must be declared before request use');
  assert.ok(partnerDeclaration < firstPartnerCall, 'partner helper must be declared before partner use');
});

test('PostgreSQL integration suite asserts the shared rate-limit migration', () => {
  assert.match(source, /'013_shared_rate_limits\.sql'/);
});

test('PostgreSQL integration creates an admin session before partner approval', () => {
  const adminSessionDeclaration = source.indexOf('const adminSession=await adminLogin.json()');
  const firstPartnerApproval = source.indexOf('const captainApplication=await applyPartner');
  assert.ok(adminSessionDeclaration >= 0 && firstPartnerApproval >= 0);
  assert.ok(adminSessionDeclaration < firstPartnerApproval, 'admin session must exist before partner approval');
});
