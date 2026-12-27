const test = require("node:test");
const assert = require("node:assert/strict");
const { canTransition, states } = require("../lib/trip-state.js");

test("supports the complete forward trip lifecycle", () => {
  const path = ["requested","accepted","arrived","started","finished"];
  for (let i=0;i<path.length-1;i++) assert.equal(canTransition(path[i],path[i+1]),true);
});
test("allows cancellation only before a trip starts", () => {
  for (const state of ["requested","accepted","arrived"]) assert.equal(canTransition(state,"cancelled"),true);
  for (const state of ["started","finished","cancelled"]) assert.equal(canTransition(state,"cancelled"),false);
});
test("rejects backward, skipped and terminal transitions", () => {
  for (const [from,to] of [["requested","started"],["accepted","finished"],["arrived","accepted"],["started","arrived"],["finished","requested"],["cancelled","accepted"]]) assert.equal(canTransition(from,to),false);
});
test("contains only the six supported states", () => assert.deepEqual(states,["requested","accepted","arrived","started","finished","cancelled"]));
