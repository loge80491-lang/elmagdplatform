const test = require("node:test");
const assert = require("node:assert/strict");
const { canDispatchTripToCaptain } = require("../lib/dispatch-eligibility.js");

const base = {
  trip: {state:"requested",captainId:null,pickup:{lat:30.0444,lng:31.2357}},
  captain: {verified:true,online:true,blocked:false,location:{lat:30.0444,lng:31.2357},locationUpdatedAtMs:990_000},
  nowMs:1_000_000
};

test("allows a verified, online, unblocked captain with fresh GPS inside 15km", () => {
  assert.equal(canDispatchTripToCaptain(base), true);
});

test("rejects assigned or non-requested trips", () => {
  assert.equal(canDispatchTripToCaptain({...base,trip:{...base.trip,state:"accepted"}}), false);
  assert.equal(canDispatchTripToCaptain({...base,trip:{...base.trip,captainId:"other"}}), false);
  assert.equal(canDispatchTripToCaptain({...base,trip:{...base.trip,captainId:""}}), false);
});

test("rejects unverified, offline, blocked, stale, or future-location captains", () => {
  for (const captain of [
    {...base.captain,verified:false},
    {...base.captain,online:false},
    {...base.captain,blocked:true},
    {...base.captain,locationUpdatedAtMs:800_000},
    {...base.captain,locationUpdatedAtMs:1_000_001}
  ]) assert.equal(canDispatchTripToCaptain({...base,captain}), false);
});

test("rejects captains outside 15km and malformed coordinates", () => {
  assert.equal(canDispatchTripToCaptain({...base,captain:{...base.captain,location:{lat:30.3,lng:31.2357}}}), false);
  assert.equal(canDispatchTripToCaptain({...base,trip:{...base.trip,pickup:{lat:91,lng:31}}}), false);
});

test("supports an explicit radius while rejecting invalid radius values", () => {
  assert.equal(canDispatchTripToCaptain({...base,radiusKm:0}), true);
  assert.equal(canDispatchTripToCaptain({...base,radiusKm:-1}), false);
  assert.equal(canDispatchTripToCaptain({...base,radiusKm:Number.NaN}), false);
});

test("fails closed for malformed runtime inputs", () => {
  assert.equal(canDispatchTripToCaptain(null), false);
  assert.equal(canDispatchTripToCaptain(undefined), false);
  assert.equal(canDispatchTripToCaptain({...base,trip:null}), false);
  assert.equal(canDispatchTripToCaptain({...base,captain:null}), false);
  assert.equal(canDispatchTripToCaptain({...base,nowMs:Number.NaN}), false);
  assert.equal(canDispatchTripToCaptain({...base,captain:{...base.captain,location:null}}), false);
});
