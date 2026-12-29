import test from "node:test";
import assert from "node:assert/strict";
import { resolveLoginProfile, resolveLoginDestination } from "../auth-profile.mjs";

test("uses an existing customer profile without replacing it", () => {
  const profile = { role: "customer", displayName: "Existing" };
  assert.deepEqual(
    resolveLoginProfile({ userProfile: profile, selectedRole: "customer" }),
    { action: "use", role: "customer", profile }
  );
});

test("uses an existing captain profile and preserves its approval fields", () => {
  const profile = { verificationStatus: "verified", availability: "offline" };
  const result = resolveLoginProfile({ captainProfile: profile, selectedRole: "captain" });
  assert.equal(result.action, "use");
  assert.equal(result.role, "captain");
  assert.equal(result.profile.verificationStatus, "verified");
  assert.equal(result.profile.availability, "offline");
});

test("repairs an Auth-only customer account after interrupted registration", () => {
  assert.deepEqual(
    resolveLoginProfile({ selectedRole: "customer" }),
    { action: "create-customer", role: "customer" }
  );
});

test("does not create an unapproved captain profile", () => {
  assert.deepEqual(
    resolveLoginProfile({ selectedRole: "captain" }),
    { action: "missing", role: "captain" }
  );
});

test("does not reinterpret a malformed user profile as a customer", () => {
  assert.deepEqual(
    resolveLoginProfile({ userProfile: { role: "admin" }, selectedRole: "customer" }),
    { action: "role-mismatch", role: "admin" }
  );
});

test("routes an authorized admin to the separate dashboard even when customer is selected", () => {
  assert.deepEqual(
    resolveLoginDestination({ isAdmin: true, selectedRole: "customer" }),
    { action: "admin-dashboard" }
  );
});

test("does not allow a non-admin to enter the admin destination", () => {
  assert.deepEqual(
    resolveLoginDestination({ isAdmin: false, selectedRole: "admin" }),
    { action: "deny-admin" }
  );
});

test("keeps customers and captains in the shared app", () => {
  assert.deepEqual(
    resolveLoginDestination({ isAdmin: false, selectedRole: "customer" }),
    { action: "customer-captain-app" }
  );
  assert.deepEqual(
    resolveLoginDestination({ isAdmin: false, selectedRole: "captain" }),
    { action: "customer-captain-app" }
  );
});
