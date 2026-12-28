const test = require("node:test");
const assert = require("node:assert/strict");
const { buildMinimalDispatchPayload, isValidCaptainDispatchInboxPayload } = require("../lib/dispatch-contract.js");

const base = {
  tripId: "trip-1",
  state: "requested",
  captainId: null,
  pickup: {lat:30.0444,lng:31.2357},
  requestedAtMs: 900_000,
  nowMs: 1_000_000,
  ttlMs: 60_000,
  vehicleType: "sedan",
  // These fields must never be copied to the captain's pre-selection inbox.
  destination: {address:"private destination",lat:30.1,lng:31.3},
  customerPhone: "01000000000",
  customerName: "Private Customer",
  notes: "private note",
  payment: {method:"cash"}
};

test("creates an allowlisted minimal captain inbox payload", () => {
  const payload = buildMinimalDispatchPayload(base, "captain-7");
  assert.deepEqual(Object.keys(payload).sort(), [
    "captainLocationUpdatedAtMs","captainUid","expiresAtMs","pickup","requestedAtMs","tripId","vehicleType"
  ]);
  assert.equal(payload.tripId, "trip-1");
  assert.equal(payload.captainUid, "captain-7");
  assert.deepEqual(payload.pickup, base.pickup);
  assert.equal(payload.expiresAtMs, 1_060_000);
  assert.equal(payload.captainLocationUpdatedAtMs, base.nowMs);
  assert.equal("destination" in payload, false);
  assert.equal("customerPhone" in payload, false);
  assert.equal("customerName" in payload, false);
  assert.equal("notes" in payload, false);
  assert.equal("payment" in payload, false);
});

test("rejects assigned or non-requested trips", () => {
  assert.throws(() => buildMinimalDispatchPayload({...base,state:"accepted"},"captain-7"), /Only unassigned/);
  assert.throws(() => buildMinimalDispatchPayload({...base,captainId:"captain-2"},"captain-7"), /Only unassigned/);
  assert.throws(() => buildMinimalDispatchPayload({...base,captainId:""},"captain-7"), /Only unassigned/);
});

test("rejects invalid coordinates, IDs, stale requests and invalid expiry", () => {
  assert.throws(() => buildMinimalDispatchPayload({...base,pickup:{lat:91,lng:31}},"captain-7"), /pickup/);
  assert.throws(() => buildMinimalDispatchPayload({...base,tripId:" "},"captain-7"), /required/);
  assert.throws(() => buildMinimalDispatchPayload({...base,requestedAtMs:1},"captain-7"), /stale/);
  assert.throws(() => buildMinimalDispatchPayload({...base,requestedAtMs:1_001_000},"captain-7"), /stale/);
  assert.throws(() => buildMinimalDispatchPayload({...base,ttlMs:0},"captain-7"), /expiry/);
  assert.throws(() => buildMinimalDispatchPayload({...base,ttlMs:300_001},"captain-7"), /expiry/);
});

test("validates inbox ownership, expiry and strict field allowlist", () => {
  const payload = buildMinimalDispatchPayload(base, "captain-7");
  assert.equal(isValidCaptainDispatchInboxPayload(payload, "captain-7", 1_010_000), true);
  assert.equal(isValidCaptainDispatchInboxPayload(payload, "captain-other", 1_010_000), false);
  assert.equal(isValidCaptainDispatchInboxPayload(payload, "captain-7", 1_060_000), false);
  assert.equal(isValidCaptainDispatchInboxPayload({...payload,destination:{lat:30,lng:31}}, "captain-7", 1_010_000), false);
  assert.equal(isValidCaptainDispatchInboxPayload({...payload,customerPhone:"01000000000"}, "captain-7", 1_010_000), false);
  assert.equal(isValidCaptainDispatchInboxPayload({...payload,pickup:{lat:30.0444,lng:31.2357,destination:{lat:30.1,lng:31.3}}}, "captain-7", 1_010_000), false);
  assert.equal(isValidCaptainDispatchInboxPayload({...payload,pickup:{lat:30.0444,lng:31.2357,customerPhone:"01000000000"}}, "captain-7", 1_010_000), false);
  assert.equal(isValidCaptainDispatchInboxPayload({...payload,pickup:{lat:91,lng:31}}, "captain-7", 1_010_000), false);
});

test("rejects stale, future-dated and malformed inbox timestamps at read time", () => {
  const payload = buildMinimalDispatchPayload(base, "captain-7");
  assert.equal(isValidCaptainDispatchInboxPayload(payload, "captain-7", 1_300_001), false);
  assert.equal(isValidCaptainDispatchInboxPayload({...payload,requestedAtMs:1_020_000}, "captain-7", 1_010_000), false);
  assert.equal(isValidCaptainDispatchInboxPayload({...payload,expiresAtMs:payload.requestedAtMs}, "captain-7", 1_010_000), false);
  assert.equal(isValidCaptainDispatchInboxPayload(payload, " ", 1_010_000), false);
  assert.equal(isValidCaptainDispatchInboxPayload(payload, "captain-7", Number.NaN), false);
  assert.equal(isValidCaptainDispatchInboxPayload({...payload,vehicleType:"   "}, "captain-7", 1_010_000), false);
});
