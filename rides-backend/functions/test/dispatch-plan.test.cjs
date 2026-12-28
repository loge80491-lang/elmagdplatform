const test = require("node:test");
const assert = require("node:assert/strict");
const { buildCaptainDispatchPlan } = require("../lib/dispatch-plan.js");

const trip = {
  tripId:"plan-trip-1",
  state:"requested",
  captainId:null,
  pickup:{lat:30.0444,lng:31.2357},
  requestedAtMs:900_000
};
const captain = (lat=30.0444,lng=31.2357)=>({
  verified:true,online:true,blocked:false,
  location:{lat,lng},locationUpdatedAtMs:990_000
});

test("fans out one minimal inbox payload to each eligible captain inside 15km",()=>{
  const entries=buildCaptainDispatchPlan(trip,[
    {uid:"captain-a",status:captain()},
    {uid:"captain-b",status:captain(30.06,31.24)},
    {uid:"captain-far",status:captain(30.3,31.2357)}
  ],1_000_000);
  assert.deepEqual(entries.map(x=>x.captainUid),["captain-a","captain-b"]);
  for(const item of entries){
    assert.equal(item.tripId,"plan-trip-1");
    assert.equal(item.expiresAtMs,1_060_000);
    assert.equal("destination" in item,false);
    assert.equal("customerPhone" in item,false);
  }
});

test("deduplicates captain IDs and skips ineligible candidates",()=>{
  const entries=buildCaptainDispatchPlan(trip,[
    {uid:"captain-a",status:captain()},
    {uid:"captain-a",status:captain()},
    {uid:"captain-pending",status:{...captain(),verified:false}},
    {uid:"captain-offline",status:{...captain(),online:false}},
    {uid:"captain-stale",status:{...captain(),locationUpdatedAtMs:800_000}}
  ],1_000_000);
  assert.deepEqual(entries.map(x=>x.captainUid),["captain-a"]);
});

test("returns no entries for assigned trips, malformed candidates, or invalid TTL",()=>{
  assert.deepEqual(buildCaptainDispatchPlan({...trip,captainId:"captain-a"},[
    {uid:"captain-a",status:captain()}
  ],1_000_000),[]);
  assert.deepEqual(buildCaptainDispatchPlan(trip,[null,{},{
    uid:"captain-a",status:captain()
  }],1_000_000,0),[]);
  assert.deepEqual(buildCaptainDispatchPlan(trip,[
    {uid:"captain-a",status:captain()}
  ],Number.NaN),[]);
});

test("does not create an inbox entry for a candidate beyond the exact radius",()=>{
  const entries=buildCaptainDispatchPlan(trip,[
    {uid:"captain-edge",status:captain(30.1793,31.2357)}
  ],1_000_000,60_000,15);
  assert.deepEqual(entries,[]);
});
