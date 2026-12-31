const test = require("node:test");
const assert = require("node:assert/strict");
const { distanceKm, selectNearbyCaptains } = require("../lib/nearby-dispatch.js");
const now = 1_800_000_000_000;
const base = { role:"captain", verificationStatus:"verified", availability:"online", blocked:false,
  lastLocationAt:now, lastLocation:{lat:30.0444,lng:31.2357} };
const captain = (id, lat, lng, extra={}) => ({...base,id,lastLocation:{lat,lng},...extra});

test("selects no more than the nearest 20 eligible captains within 15km", () => {
  const candidates = Array.from({length:30},(_,i)=>captain("c"+String(i).padStart(2,"0"),30.0444+i*0.001,31.2357));
  const selected = selectNearbyCaptains({lat:30.0444,lng:31.2357},candidates,now);
  assert.equal(selected.length,20);
  assert.deepEqual(selected.map(x=>x.id),candidates.slice(0,20).map(x=>x.id));
  assert.ok(selected.every(x=>x.distanceKm<=15));
});
test("excludes unverified, offline, blocked, stale, future and invalid GPS records", () => {
  const candidates = [
    captain("ok",30.045,31.236),
    captain("pending",30.045,31.236,{verificationStatus:"pending"}),
    captain("offline",30.045,31.236,{availability:"offline"}),
    captain("blocked",30.045,31.236,{blocked:true}),
    captain("stale",30.045,31.236,{lastLocationAt:now-90_001}),
    captain("future",30.045,31.236,{lastLocationAt:now+1}),
    captain("bad",91,31.236)
  ];
  assert.deepEqual(selectNearbyCaptains({lat:30.0444,lng:31.2357},candidates,now).map(x=>x.id),["ok"]);
});
test("excludes captains outside 15km and resolves equal distances deterministically", () => {
  const candidates = [
    captain("far",30.3,31.2357),
    captain("z",30.045,31.236),
    captain("a",30.045,31.236)
  ];
  const selected = selectNearbyCaptains({lat:30.0444,lng:31.2357},candidates,now);
  assert.deepEqual(selected.map(x=>x.id),["a","z"]);
  assert.ok(distanceKm({lat:30,lng:31},{lat:30,lng:31})===0);
});
test("rejects invalid pickup and invalid dispatch limits", () => {
  assert.throws(()=>selectNearbyCaptains({lat:91,lng:0},[],now));
  assert.throws(()=>selectNearbyCaptains({lat:0,lng:0},[],now,15,0));
});
