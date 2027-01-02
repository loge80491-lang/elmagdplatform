const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('R88 marketplace order snapshot uses the computed unit price in currency units', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/server.js'), 'utf8');
  assert.match(source, /const unitCents=Math\.round\(Number\(product\.price\)\*100\)/);
  assert.match(source, /unit_price:unitCents\/100,quantity:item\.quantity/);
  assert.doesNotMatch(source, /unit_price:unit,quantity:item\.quantity/);
});
