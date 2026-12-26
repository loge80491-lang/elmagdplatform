'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const root=path.join(__dirname,'..');const src=fs.readFileSync(path.join(root,'src/server.js'),'utf8');const migration=fs.readFileSync(path.join(root,'005_mobility_lifecycle.sql'),'utf8');
test('customer cancellation is limited to own unassigned trips',()=>{assert.match(src,/customer_id=\$2 AND state IN \('requested','offered'\)/);});
test('captain progression is ownership and state constrained',()=>{assert.match(src,/captain_id=\$2 AND \(\(state='accepted'/);assert.match(src,/state='arriving' AND \$3='in_progress'/);assert.match(src,/state='in_progress' AND \$3='completed'/);});
test('trip transitions are audited and indexes are present',()=>{assert.match(src,/trip\.\$\{next\}/);assert.match(migration,/mobility_trips_customer_history_idx/);assert.match(migration,/mobility_trips_captain_history_idx/);});
