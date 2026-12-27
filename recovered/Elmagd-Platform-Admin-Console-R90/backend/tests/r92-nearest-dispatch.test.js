'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const src=fs.readFileSync(path.join(root,'src/server.js'),'utf8');
const ui=fs.readFileSync(path.join(root,'public/portal.js'),'utf8');
const migration=fs.readFileSync(path.join(root,'015_mobility_nearest_dispatch.sql'),'utf8');
const acceptance=fs.readFileSync(path.join(root,'023_mobility_accept_requires_fresh_presence.sql'),'utf8');
const serializedAcceptance=fs.readFileSync(path.join(root,'024_mobility_accept_serializes_captain_assignments.sql'),'utf8');
const adminGuard=fs.readFileSync(path.join(root,'025_mobility_admin_suspension_guard.sql'),'utf8');

test('trip creation requires valid pickup coordinates for proximity dispatch',()=>{
  assert.match(src,/valid_route_coordinates_required/);
  assert.match(src,/dispatch_mobility_trip\(\$1\)/);
  assert.match(ui,/pickup_latitude/);
  assert.match(ui,/pickup_longitude/);
});
test('available trips are restricted to the captain with an active unexpired offer',()=>{
  assert.match(src,/o\.captain_id=\$1 AND o\.status='offered' AND o\.expires_at>now\(\)/);
  assert.match(src,/dispatch_expired_mobility_offers/);
});
test('captain can reject only their own active offer and trigger next dispatch',()=>{
  assert.ok(src.includes('const tripOffer=path.match'));
  assert.match(src,/status='declined'.*captain_id=\$2/s);
  assert.match(src,/dispatch_mobility_trip\(\$1\)/);
  assert.match(ui,/data-reject-offer/);
});
test('nearest dispatch selects fresh approved online captains without active trips',()=>{
  assert.match(migration,/a\.state='approved'/);
  assert.match(migration,/p\.is_online=true AND p\.last_seen_at>now\(\)-interval '90 seconds'/);
  assert.match(migration,/ORDER BY[\s\S]*LIMIT 1[\s\S]*FOR UPDATE OF p SKIP LOCKED/);
  assert.match(migration,/expires_at>now\(\)/);
});
test('acceptance requires the captain-specific unexpired offer',()=>{
  assert.match(migration,/captain_offer_not_active/);
  assert.match(migration,/status='accepted'/);
});

test('online captain activates waiting-trip dispatch and offline captain releases pending offers',()=>{
  assert.match(src,/if\(online\)[\s\S]*dispatch_mobility_trip\(\$1\)/);
  assert.match(src,/status='expired'[\s\S]*dispatch_mobility_trip\(\$1\)/);
  assert.match(migration,/pending\.status='offered' AND pending\.expires_at>now\(\)/);
});
test('customer can use browser location and captain offer inbox refreshes automatically',()=>{
  assert.match(ui,/navigator\.geolocation\.getCurrentPosition/);
  assert.match(ui,/captainOffersPollTimer=setInterval/);
});

test('customer cancellation is transactional, idempotent and invalidates pickup credentials',()=>{
  const start=src.indexOf("if(next==='cancelled')");
  const end=src.indexOf("if(!(a.kind==='captain'&&['arriving','completed'].includes(next)))",start);
  const cancel=src.slice(start,end);
  assert.ok(cancel.includes('withTransaction(async c=>'));
  assert.ok(cancel.includes("state IN ('requested','offered','accepted','arriving')"));
  assert.ok(cancel.includes('captain_lat=NULL'));
  assert.ok(cancel.includes('captain_lng=NULL'));
  assert.ok(cancel.includes('captain_location_at=NULL'));
  assert.ok(cancel.includes('pickup_code_hash=NULL'));
  assert.ok(cancel.includes('pickup_code_ciphertext=NULL'));
  assert.ok(cancel.includes('pickup_code_iv=NULL'));
  assert.ok(cancel.includes('pickup_code_tag=NULL'));
  assert.ok(cancel.includes('pickup_code_expires_at=NULL'));
  assert.ok(cancel.includes("a.kind==='customer'?'trip.cancelled':'trip.captain_cancelled_reassigned'"));
});
test('customer cancellation invalidates any still-pending captain offer',()=>{
  assert.match(src,/UPDATE mobility_trip_offers SET status='declined',[\s\S]*WHERE trip_id=\$1 AND status IN \('offered','accepted'\)/);
});

test('admin-only endpoint returns fresh approved captain locations for operations view',()=>{
  assert.match(src,/path==='\/v1\/admin\/mobility\/captains\/online'[\s\S]*needAuth\(req,res,\['admin'\]\)/);
  assert.match(src,/p\.last_seen_at>now\(\)-interval '90 seconds'/);
  const admin=fs.readFileSync(path.join(root,'public/admin-live.js'),'utf8');
  assert.match(admin,/api\('\/v1\/admin\/mobility\/captains\/online'\)/);
  assert.match(admin,/google\.com\/maps\?q=/);
});


test('acceptance serializes trip then offer and rejects expired or stale captain presence',()=>{
  assert.ok(acceptance.includes("WHERE id=p_trip_id AND captain_id IS NULL AND state='offered'"));
  assert.ok(acceptance.includes("FOR UPDATE"));
  assert.ok(acceptance.includes("AND status='offered' AND expires_at>now()"));
  assert.ok(acceptance.includes("is_online=true"));
  assert.ok(acceptance.includes("last_seen_at>now()-interval '90 seconds'"));
  assert.ok(acceptance.includes("captain_not_online"));
});

test('acceptance route wraps the database transition and pickup-code issuance in one transaction',()=>{
  const accept=src.slice(src.indexOf("const accept=path.match"),src.indexOf("const tripOffer=path.match"));
  assert.ok(accept.includes("withTransaction(async c=>"));
  assert.ok(accept.includes("accept_mobility_trip"));
  assert.ok(accept.includes("pickup_code_hash"));
});


test('acceptance locks captain presence and rejects overlapping live assignments or offers',()=>{
  assert.ok(serializedAcceptance.includes('FOR UPDATE'));
  assert.ok(serializedAcceptance.includes("last_seen_at>now()-interval '90 seconds'"));
  assert.ok(serializedAcceptance.indexOf('FROM mobility_captain_presence') < serializedAcceptance.indexOf('FROM mobility_trip_offers'),'lock presence before offer to match offline availability updates');
  assert.ok(serializedAcceptance.includes("id<>p_trip_id"));
  assert.ok(serializedAcceptance.includes("state IN ('accepted','arriving','in_progress')"));
  assert.ok(serializedAcceptance.includes("status='offered'"));
  assert.ok(serializedAcceptance.includes('captain_already_assigned'));
  assert.ok(serializedAcceptance.includes('captain_has_other_offer'));
});
test('acceptance rechecks captain approval after acquiring the trip and actor locks',()=>{assert.ok(adminGuard.includes("WHERE id=p_trip_id AND captain_id IS NULL AND state='offered'"));assert.ok(adminGuard.indexOf('FROM mobility_trips')<adminGuard.indexOf('FROM actors'));assert.ok(adminGuard.indexOf('FROM actors')<adminGuard.indexOf('FROM mobility_captain_presence'));assert.ok(adminGuard.indexOf('FROM mobility_captain_presence')<adminGuard.indexOf('FROM mobility_trip_offers'));assert.ok(adminGuard.includes('FOR UPDATE'));assert.ok(adminGuard.includes('captain_not_approved'));});
