const test = require("node:test");
const assert = require("node:assert/strict");
const {
  DEFAULT_DISPATCH_RADIUS_KM,
  haversineKm,
  isCaptainEligibleForDispatch,
  isValidGeoPoint,
  isWithinDispatchRadius
} = require("../lib/dispatch-geo.js");

test("validates finite geographic coordinates and rejects malformed points", () => {
  assert.equal(isValidGeoPoint({lat:30.0444,lng:31.2357}),true);
  for (const point of [
    null, {}, {lat:"30",lng:31}, {lat:NaN,lng:31}, {lat:Infinity,lng:31},
    {lat:90.01,lng:0}, {lat:0,lng:-180.01}, {lat:-90,lng:180.01}
  ]) assert.equal(isValidGeoPoint(point),false);
});

test("Haversine distance is symmetric and zero for the same point", () => {
  const a={lat:30.0444,lng:31.2357}, b={lat:30.0626,lng:31.2497};
  assert.equal(haversineKm(a,a),0);
  assert.ok(Math.abs(haversineKm(a,b)-haversineKm(b,a))<1e-10);
  assert.ok(haversineKm(a,b)>0 && haversineKm(a,b)<3);
});

test("handles antimeridian and high-latitude distances without NaN", () => {
  assert.ok(haversineKm({lat:0,lng:179.9},{lat:0,lng:-179.9})<23);
  assert.ok(Number.isFinite(haversineKm({lat:89.9,lng:0},{lat:89.9,lng:90})));
});

test("15 km boundary is inclusive and points beyond it are excluded", () => {
  const origin={lat:30,lng:31};
  const kmToDegrees=km=>km/6371*180/Math.PI;
  const at15={lat:30+kmToDegrees(15),lng:31};
  const at15Plus={lat:30+kmToDegrees(15.01),lng:31};
  assert.equal(DEFAULT_DISPATCH_RADIUS_KM,15);
  assert.equal(isWithinDispatchRadius(origin,at15,15),true);
  assert.equal(isWithinDispatchRadius(origin,at15Plus,15),false);
});

test("rejects invalid dispatch radii", () => {
  assert.throws(()=>isWithinDispatchRadius({lat:0,lng:0},{lat:0,lng:0},-1),RangeError);
  assert.throws(()=>isWithinDispatchRadius({lat:0,lng:0},{lat:0,lng:0},Infinity),RangeError);
});

test("captain eligibility requires verified, online, unblocked and fresh location", () => {
  const now=1_000_000;
  const captain={verified:true,online:true,blocked:false,location:{lat:30.0444,lng:31.2357},locationUpdatedAtMs:now-60_000};
  assert.equal(isCaptainEligibleForDispatch(captain,now),true);
  assert.equal(isCaptainEligibleForDispatch({...captain,verified:false},now),false);
  assert.equal(isCaptainEligibleForDispatch({...captain,online:false},now),false);
  assert.equal(isCaptainEligibleForDispatch({...captain,blocked:true},now),false);
  assert.equal(isCaptainEligibleForDispatch({...captain,locationUpdatedAtMs:now-120_001},now),false);
  assert.equal(isCaptainEligibleForDispatch({...captain,locationUpdatedAtMs:now+1},now),false);
  assert.equal(isCaptainEligibleForDispatch({...captain,location:{lat:91,lng:31}},now),false);
});
