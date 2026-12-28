import test from "node:test";
import assert from "node:assert/strict";
import { resolveFirebaseEnvironment } from "./firebase-environment.mjs";

test("production remains the default when no environment is selected", () => {
  assert.equal(resolveFirebaseEnvironment(""), "production");
  assert.equal(resolveFirebaseEnvironment("?source=bookmark"), "production");
});

test("both explicit staging query parameters select the isolated project", () => {
  assert.equal(resolveFirebaseEnvironment("?firebase=staging"), "staging");
  assert.equal(resolveFirebaseEnvironment("?firebaseEnv=staging"), "staging");
});

test("an explicit production selection takes precedence over the legacy alias", () => {
  assert.equal(resolveFirebaseEnvironment("?firebaseEnv=production&firebase=staging"), "production");
  assert.equal(resolveFirebaseEnvironment("?firebase=production"), "production");
  assert.equal(resolveFirebaseEnvironment("?firebase=STAGING"), "production");
});
