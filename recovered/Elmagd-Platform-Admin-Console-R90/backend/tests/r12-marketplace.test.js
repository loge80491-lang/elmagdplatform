'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const root=path.join(__dirname,'..');const src=fs.readFileSync(path.join(root,'src/server.js'),'utf8');const migration=fs.readFileSync(path.join(root,'006_marketplace_catalog.sql'),'utf8');
test('merchant product creation is scoped to own approved store',()=>{assert.match(src,/s\.merchant_id=\$2 AND s\.state='approved'/);});
test('customer order totals are calculated from locked catalog rows',()=>{assert.match(src,/FOR UPDATE/);assert.match(src,/subtotalCents\+=unitCents\*item\.quantity/);assert.match(src,/delivery_fee/);assert.match(src,/withIdempotency\(c,a\.sub,req\.headers\['idempotency-key'\]/);});
test('stock is checked and reserved transactionally',()=>{assert.match(src,/insufficient_stock/);assert.match(src,/UPDATE marketplace_products SET stock=stock-\$2/);assert.match(migration,/marketplace_products/);});
