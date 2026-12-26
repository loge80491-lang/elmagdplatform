'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..', '..');
const blueprint = fs.readFileSync(path.join(root, 'render.yaml'), 'utf8');
const guide = fs.readFileSync(path.join(root, 'R63_RENDER_DEPLOYMENT_PREP.md'), 'utf8');

test('Render blueprint defines API service without provisioning a database', () => {
  assert.match(blueprint, /type: web/);
  assert.match(blueprint, /rootDir: backend/);
  assert.match(blueprint, /healthCheckPath: \/health\/ready/);
  assert.match(blueprint, /key: PGSSLMODE\n        value: "require"/);
  assert.doesNotMatch(blueprint, /type: pserv|type: keyvalue|databases:/);
  assert.match(blueprint, /DATABASE_URL/);
  assert.match(blueprint, /JWT_SECRET/);
});

test('deployment guide requires staging checks and documents non-deployed status', () => {
  assert.match(guide, /does not provision PostgreSQL/);
  assert.match(guide, /Apply migrations manually to staging/);
  assert.match(guide, /not deployed/i);
  assert.match(guide, /package-lock\.json/);
});
