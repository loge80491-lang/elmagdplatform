'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const src=fs.readFileSync(path.join(root,'src/server.js'),'utf8');
const portal=fs.readFileSync(path.join(root,'public/portal.js'),'utf8');

test('captain location API returns latitude, longitude and updated_at fields consumed by the rider portal',()=>{
  assert.match(src,/captain_lat AS latitude,captain_lng AS longitude,captain_location_at AS updated_at/);
  assert.match(portal,/d\.location\.latitude/);
  assert.match(portal,/d\.location\.longitude/);
  assert.match(portal,/d\.location\.updated_at/);
});
test('rider portal polls current trip location while trip is active',()=>{
  assert.match(portal,/setInterval\(poll,15000\)/);
  assert.match(portal,/\/v1\/mobility\/trips\/\$\{id\}\/location/);
});

test('captain presence heartbeat refreshes immediately after network recovery and tab resume',()=>{
  assert.ok(portal.includes("window.addEventListener('online',()=>{if(captainOnline)refreshCaptainPresence().catch(()=>{})"));
  assert.ok(portal.includes("document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){refreshTripLocation().catch(()=>{});refreshCaptainPresence().catch(()=>{})}})"));
  assert.ok(portal.includes("captainHeartbeat=setInterval(()=>refreshCaptainPresence().catch(()=>{}),30000)"));
  assert.ok(portal.includes("if(!captainOnline||generation!==captainPresenceGeneration)return"));
});
test('captain presence refresh sends no heartbeat while offline and sends a fresh location after reconnect',async()=>{
  let online=false,positionReads=0,requests=0;
  const context={captainOnline:true,actor:{kind:'captain'},captainPresenceInFlight:false,captainPresenceGeneration:3,
    navigator:{get onLine(){return online;},geolocation:{getCurrentPosition(resolve){positionReads++;resolve({coords:{latitude:30.1,longitude:31.2}})}}},
    api:async(path,options)=>{requests++;assert.equal(path,'/v1/captain/availability');const body=JSON.parse(options.body);assert.equal(body.online,true);assert.equal(body.latitude,30.1);assert.equal(body.longitude,31.2);},
    $:()=>({set textContent(value){void value;}})
  };
  const start=portal.indexOf('function getCaptainPosition(){');
  const end=portal.indexOf('\nasync function flushTripLocation',start);
  assert.ok(start>=0&&end>start);
  vm.runInNewContext(portal.slice(start,end)+';globalThis.refreshCaptainPresence=refreshCaptainPresence;',context);
  await context.refreshCaptainPresence();
  assert.equal(positionReads,0);
  assert.equal(requests,0);
  online=true;
  await context.refreshCaptainPresence();
  assert.equal(positionReads,1);
  assert.equal(requests,1);
});
test('late captain heartbeat location callback cannot restore presence after generation changes',async()=>{
  let release,requests=0;
  const context={captainOnline:true,actor:{kind:'captain'},captainPresenceInFlight:false,captainPresenceGeneration:4,
    navigator:{onLine:true,geolocation:{getCurrentPosition(resolve){release=resolve;}}},
    api:async()=>{requests++;},
    $:()=>({set textContent(value){void value;}})
  };
  const start=portal.indexOf('function getCaptainPosition(){');
  const end=portal.indexOf('\nasync function flushTripLocation',start);
  vm.runInNewContext(portal.slice(start,end)+';globalThis.refreshCaptainPresence=refreshCaptainPresence;',context);
  const pending=context.refreshCaptainPresence();
  context.captainPresenceGeneration++;
  context.captainOnline=false;
  release({coords:{latitude:30.1,longitude:31.2}});
  await pending;
  assert.equal(requests,0);
  assert.equal(context.captainPresenceInFlight,false);
});
test('captain presence failure explains the 90-second server freshness window and records successful refresh time',()=>{\n  assert.match(portal,/captainPresenceLastSuccessAt=Date\.now\(\)/);\n  assert.match(portal,/الأقدم من 90 ثانية/);\n  assert.match(portal,/قد يستبعدك الخادم من الرحلات الجديدة بعد 90 ثانية/);\n});\ntest('captain trip tracking retains the latest point and retries after reconnect',()=>{
  assert.match(portal,/pendingTripLocation=\{latitude:pos\.coords\.latitude,longitude:pos\.coords\.longitude,sequence:\+\+locationSequence\}/);
  assert.match(portal,/window\.addEventListener\('online'/);
  assert.match(portal,/window\.addEventListener\('offline'/);
  assert.match(portal,/if\(!locationTripId\|\|!pendingTripLocation\|\|locationSendInFlight\|\|!navigator\.onLine\)return/);
  assert.match(portal,/locationRetryTimer=setInterval\(\(\)=>\{if\(pendingTripLocation\)/);
  assert.match(portal,/pendingTripLocation\?\.sequence===point\.sequence/);
  assert.match(portal,/finally\{locationSendInFlight=false\}/);
  assert.match(portal,/سيعاد الإرسال تلقائياً عند عودة الاتصال/);
});
test('captain trip tracking clears pending retries when sharing stops or the trip ends',()=>{
  assert.match(portal,/pendingTripLocation=null;if\(locationRetryTimer\)clearInterval\(locationRetryTimer\)/);
});


test('captain GPS sharing stops after explicit trip cancellation and terminal status',()=>{
  assert.match(portal,/function stopCaptainLocationSharing\(tripId\)/);
  assert.match(portal,/await api\(\`\/v1\/mobility\/trips\/\$\{b\.dataset\.cancelTrip\}\/status\`[\s\S]*?stopCaptainLocationSharing\(b\.dataset\.cancelTrip\)/);
  assert.match(portal,/\['completed','cancelled'\]\.includes\(b\.dataset\.tripState\)\)stopCaptainLocationSharing\(b\.dataset\.id\)/);
});
test('captain GPS sharing is reconciled when refreshed trip list no longer has an active tracked trip',()=>{
  assert.match(portal,/if\(locationTripId&&!mine\.trips\.some\(x=>x\.id===locationTripId&&\['accepted','arriving','in_progress'\]\.includes\(x\.state\)\)\)stopCaptainLocationSharing\(locationTripId\)/);
});
test('stopping GPS sharing clears watch, retry timer and pending point without releasing in-flight lock',()=>{
  const start=portal.indexOf('function stopCaptainLocationSharing(tripId)');
  const end=portal.indexOf('function nextTrip(',start);
  assert.ok(start>=0&&end>start);
  const helper=portal.slice(start,end);
  assert.match(helper,/clearWatch/);
  assert.match(helper,/clearInterval\(locationRetryTimer\)/);
  assert.match(helper,/pendingTripLocation=null/);
  assert.doesNotMatch(helper,/locationSendInFlight=false/);
});

function loadTrackingFlush(context){
  const start=portal.indexOf('async function flushTripLocation(){');
  const end=portal.indexOf('\nasync function refreshTripLocation',start);
  assert.ok(start>=0&&end>start,'tracking flush helper must be present');
  vm.runInNewContext(portal.slice(start,end)+';globalThis.flushTripLocation=flushTripLocation;',context);
}
test('tracking flush preserves offline and failed points, then clears after successful retry',async()=>{
  let online=false,attempts=0,notice='';
  const context={locationTripId:'trip-retry',pendingTripLocation:{latitude:30.1,longitude:31.2,sequence:1},locationSendInFlight:false,lastLocationSent:0,navigator:{get onLine(){return online;}},Date,api:async()=>{attempts++;if(attempts===1)throw new Error('temporary_network_error');},$:()=>({set textContent(value){notice=value;}})};
  loadTrackingFlush(context);
  await context.flushTripLocation();
  assert.equal(attempts,0);
  assert.equal(context.pendingTripLocation.sequence,1);
  online=true;
  await context.flushTripLocation();
  assert.equal(attempts,1);
  assert.equal(context.pendingTripLocation.sequence,1);
  assert.equal(context.locationSendInFlight,false);
  assert.match(notice,/سيعاد الإرسال تلقائياً/);
  await context.flushTripLocation();
  assert.equal(attempts,2);
  assert.equal(context.pendingTripLocation,null);
});
test('tracking flush serializes requests and never clears a newer GPS point',async()=>{
  let release,attempts=0;
  const context={locationTripId:'trip-sequence',pendingTripLocation:{latitude:30.1,longitude:31.2,sequence:1},locationSendInFlight:false,lastLocationSent:0,navigator:{onLine:true},Date,api:()=>{attempts++;return new Promise(resolve=>{release=resolve;});},$:()=>({set textContent(value){void value;}})};
  loadTrackingFlush(context);
  const first=context.flushTripLocation();
  context.pendingTripLocation={latitude:30.2,longitude:31.3,sequence:2};
  await context.flushTripLocation();
  assert.equal(attempts,1,'only one location request may be in flight');
  release();
  await first;
  assert.equal(context.pendingTripLocation.sequence,2,'the newer point must remain queued after the older request resolves');
  assert.equal(context.locationSendInFlight,false);
});


test('switching trips does not release an in-flight location request lock',async()=>{
  let release,attempts=0;
  const context={locationTripId:'trip-old',pendingTripLocation:{latitude:30.1,longitude:31.2,sequence:1},locationSendInFlight:false,lastLocationSent:0,navigator:{onLine:true},Date,api:()=>{attempts++;if(attempts===1)return new Promise(resolve=>{release=resolve;});return Promise.resolve();},$:()=>({set textContent(value){void value;}})};
  loadTrackingFlush(context);
  const oldRequest=context.flushTripLocation();
  context.locationTripId='trip-new';
  context.pendingTripLocation={latitude:30.4,longitude:31.5,sequence:2};
  await context.flushTripLocation();
  assert.equal(attempts,1,'new trip must wait for the old in-flight request to settle');
  release();
  await oldRequest;
  assert.equal(context.pendingTripLocation.sequence,2,'old response must not clear the new trip point');
  await context.flushTripLocation();
  assert.equal(attempts,2,'new trip point should send after the old request releases the lock');
});
test('starting location sharing never resets the global in-flight request lock',()=>{
  const start=portal.indexOf('if(b.dataset.shareLocation){');
  const end=portal.indexOf('if(b.dataset.pickupCode)',start);
  assert.ok(start>=0&&end>start,'share-location action must be present');
  assert.doesNotMatch(portal.slice(start,end),/locationSendInFlight=false/);
});

function loadRefreshTracking(context){
  const start=portal.indexOf('async function refreshTripLocation(){');
  const end=portal.indexOf('\ndocument.addEventListener',start);
  assert.ok(start>=0&&end>start,'foreground refresh helper must be present');
  vm.runInNewContext(portal.slice(start,end)+';globalThis.refreshTripLocation=refreshTripLocation;',context);
}
test('foreground resume requests a fresh GPS point and sends it for the active trip',async()=>{
  let requested=null,sent=0;
  const context={locationTripId:'trip-foreground',locationWatchGeneration:7,locationSequence:4,lastLocationSent:Date.now(),pendingTripLocation:null,navigator:{onLine:true,geolocation:{getCurrentPosition(ok,fail,options){requested={ok,fail,options};}}},document:{visibilityState:'visible'},flushTripLocation:async()=>{sent++;},$:()=>({set textContent(value){void value;}})};
  loadRefreshTracking(context);
  await context.refreshTripLocation();
  assert.ok(requested);
  assert.equal(requested.options.maximumAge,0);
  requested.ok({coords:{latitude:30.3,longitude:31.4}});
  await Promise.resolve();
  assert.equal(context.pendingTripLocation.latitude,30.3);
  assert.equal(context.pendingTripLocation.longitude,31.4);
  assert.equal(context.pendingTripLocation.sequence,5);
  assert.equal(context.lastLocationSent,0);
  assert.equal(sent,1);
});
test('foreground GPS refresh does nothing while hidden or offline',async()=>{
  let calls=0;
  const context={locationTripId:'trip-hidden',locationWatchGeneration:0,locationSequence:0,navigator:{onLine:false,geolocation:{getCurrentPosition(){calls++;}}},document:{visibilityState:'hidden'},flushTripLocation:async()=>{},$:()=>({set textContent(value){void value;}})};
  loadRefreshTracking(context);
  await context.refreshTripLocation();
  assert.equal(calls,0);
});

function loadCaptainQueue(context){
  const start=portal.indexOf('function queueCaptainLocation(tripId,pos,generation){');
  const end=portal.indexOf('\nasync function refreshTripLocation',start);
  assert.ok(start>=0&&end>start,'captain location queue helper must be present');
  vm.runInNewContext(portal.slice(start,end)+';globalThis.queueCaptainLocation=queueCaptainLocation;',context);
}
test('late GPS callback from a previous trip cannot enqueue a point for the new trip',()=>{
  const context={locationTripId:'trip-new',locationWatchGeneration:5,pendingTripLocation:{latitude:30.5,longitude:31.5,sequence:9},locationSequence:9,flushTripLocation:()=>{throw new Error('stale trip must not flush');}};
  loadCaptainQueue(context);
  context.queueCaptainLocation('trip-old',{coords:{latitude:29.9,longitude:30.9}},5);
  assert.equal(context.pendingTripLocation.latitude,30.5);
  assert.equal(context.pendingTripLocation.sequence,9);
  assert.equal(context.locationSequence,9);
});
test('GPS callback for the active trip queues the newest point',()=>{
  let flushes=0;
  const context={locationTripId:'trip-current',locationWatchGeneration:3,pendingTripLocation:null,locationSequence:2,flushTripLocation:()=>{flushes++;return Promise.resolve();}};
  loadCaptainQueue(context);
  context.queueCaptainLocation('trip-current',{coords:{latitude:30.6,longitude:31.6}},3);
  assert.equal(context.pendingTripLocation.latitude,30.6);
  assert.equal(context.pendingTripLocation.sequence,3);
  assert.equal(flushes,1);
});


test('late callback from a stopped watch is ignored after restarting the same trip',()=>{
  let flushes=0;
  const context={locationTripId:'trip-same',locationWatchGeneration:12,pendingTripLocation:null,locationSequence:4,flushTripLocation:()=>{flushes++;return Promise.resolve();}};
  loadCaptainQueue(context);
  context.queueCaptainLocation('trip-same',{coords:{latitude:29.9,longitude:30.9}},11);
  assert.equal(context.pendingTripLocation,null,'callback from the previous watch generation must be ignored');
  assert.equal(flushes,0);
  context.queueCaptainLocation('trip-same',{coords:{latitude:30.7,longitude:31.7}},12);
  assert.equal(context.pendingTripLocation.latitude,30.7);
  assert.equal(context.pendingTripLocation.sequence,5);
  assert.equal(flushes,1);
});

test('late foreground GPS response is ignored after same-trip watch restart',async()=>{
  let requested=null,flushes=0;
  const context={locationTripId:'trip-resume',locationWatchGeneration:20,locationSequence:0,navigator:{onLine:true,geolocation:{getCurrentPosition(ok,fail,options){requested={ok,fail,options};}}},document:{visibilityState:'visible'},flushTripLocation:async()=>{flushes++;},$:()=>({set textContent(value){void value;}})};
  loadRefreshTracking(context);
  await context.refreshTripLocation();
  context.locationWatchGeneration++;
  requested.ok({coords:{latitude:30.8,longitude:31.8}});
  await Promise.resolve();
  assert.equal(context.pendingTripLocation,undefined);
  assert.equal(flushes,0);
});
