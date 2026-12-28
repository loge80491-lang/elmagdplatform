const test = require("node:test");
const assert = require("node:assert/strict");
const { isDispatchInboxStillEligible } = require("../lib/dispatch-inbox-eligibility.js");

const nowMs = 1_000_000;
const areas = [{id:"zone-a",center:{lat:30.0444,lng:31.2357},radiusKm:20,adjacentZoneIds:[],active:true}];
const base = {
  trip:{tripId:"trip-1",state:"requested",captainId:null,pickup:{lat:30.0444,lng:31.2357},requestedAtMs:950_000},
  captain:{uid:"captain-1",verified:true,online:true,blocked:false,serviceZoneIds:["zone-a"]},
  location:{lat:30.05,lng:31.24,updatedAtMs:990_000},
  inbox:{tripId:"trip-1",captainUid:"captain-1",expiresAtMs:1_060_000,captainLocationUpdatedAtMs:990_000},
  areas,nowMs
};

test("keeps an invitation only while its exact current eligibility remains valid",()=>{
  assert.equal(isDispatchInboxStillEligible(base),true);
});
test("revokes invitations for offline, unverified, or blocked captains",()=>{
  assert.equal(isDispatchInboxStillEligible({...base,captain:{...base.captain,online:false}}),false);
  assert.equal(isDispatchInboxStillEligible({...base,captain:{...base.captain,verified:false}}),false);
  assert.equal(isDispatchInboxStillEligible({...base,captain:{...base.captain,blocked:true}}),false);
});
test("revokes invitations when GPS is stale, changed, or outside the radius",()=>{
  assert.equal(isDispatchInboxStillEligible({...base,location:{...base.location,updatedAtMs:800_000}}),false);
  assert.equal(isDispatchInboxStillEligible({...base,location:{...base.location,lat:30.3}}),false);
  assert.equal(isDispatchInboxStillEligible({...base,inbox:{...base.inbox,captainLocationUpdatedAtMs:989_000}}),false);
});
test("revokes expired, stale, assigned, or non-requested trips",()=>{
  assert.equal(isDispatchInboxStillEligible({...base,inbox:{...base.inbox,expiresAtMs:nowMs}}),false);
  assert.equal(isDispatchInboxStillEligible({...base,trip:{...base.trip,requestedAtMs:900_000}}),false);
  assert.equal(isDispatchInboxStillEligible({...base,trip:{...base.trip,captainId:"captain-2"}}),false);
  assert.equal(isDispatchInboxStillEligible({...base,trip:{...base.trip,state:"cancelled"}}),false);
});
test("revokes invitations outside active service zones",()=>{
  assert.equal(isDispatchInboxStillEligible({...base,captain:{...base.captain,serviceZoneIds:["zone-b"]}}),false);
});
