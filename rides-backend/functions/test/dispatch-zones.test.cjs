const test = require("node:test");
const assert = require("node:assert/strict");
const {
  getTripEligibleZoneIds,
  resolveCaptainDispatchLocation,
} = require("../lib/dispatch-zones.js");

const areas = [
  {id:"west",center:{lat:30,lng:31},radiusKm:5,adjacentZoneIds:["east"],active:true},
  {id:"east",center:{lat:30,lng:31.1},radiusKm:5,adjacentZoneIds:["west"],active:true},
  {id:"disabled",center:{lat:30,lng:31.2},radiusKm:5,adjacentZoneIds:[],active:false},
];

test("pickup zone expansion includes configured active neighbouring zones only",()=>{
  assert.deepEqual(getTripEligibleZoneIds({lat:30,lng:31},areas),["east","west"]);
  assert.deepEqual(getTripEligibleZoneIds({lat:30,lng:31.2},areas),[]);
});

test("fresh live GPS is authoritative even if it is outside the service-centre fallback",()=>{
  const result=resolveCaptainDispatchLocation({
    liveLocation:{lat:30.5,lng:31.5},locationUpdatedAtMs:990_000,nowMs:1_000_000,
    selectedZoneIds:["west"],eligibleZoneIds:["west"],areas,pickup:{lat:30,lng:31}
  });
  assert.equal(result.source,"live");
  assert.deepEqual(result.location,{lat:30.5,lng:31.5});
});

test("missing or stale GPS falls back to the nearest selected eligible zone centre",()=>{
  const result=resolveCaptainDispatchLocation({
    liveLocation:null,locationUpdatedAtMs:0,nowMs:1_000_000,
    selectedZoneIds:["east","west"],eligibleZoneIds:["east","west"],areas,pickup:{lat:30,lng:31}
  });
  assert.equal(result.source,"zone_center");
  assert.equal(result.fallbackZoneId,"west");
  assert.deepEqual(result.location,areas[0].center);
});

test("no selected eligible service zone means no fallback location",()=>{
  const result=resolveCaptainDispatchLocation({
    liveLocation:null,locationUpdatedAtMs:0,nowMs:1_000_000,
    selectedZoneIds:["disabled"],eligibleZoneIds:["west"],areas,pickup:{lat:30,lng:31}
  });
  assert.equal(result,null);
});

test("stale live GPS is rejected and cannot use a zone-centre fallback",()=>{
  const result=resolveCaptainDispatchLocation({
    liveLocation:{lat:30.5,lng:31.5},locationUpdatedAtMs:700_000,nowMs:1_000_000,
    selectedZoneIds:["west"],eligibleZoneIds:["west"],areas,pickup:{lat:30,lng:31}
  });
  assert.equal(result,null);
});

test("a future-dated live GPS fix is rejected rather than treated as missing",()=>{
  const result=resolveCaptainDispatchLocation({
    liveLocation:{lat:30.5,lng:31.5},locationUpdatedAtMs:1_001_000,nowMs:1_000_000,
    selectedZoneIds:["west"],eligibleZoneIds:["west"],areas,pickup:{lat:30,lng:31}
  });
  assert.equal(result,null);
});
