import test from "node:test";
import assert from "node:assert/strict";
import { resolveFirebaseEnvironment } from "./firebase-environment.mjs";

test("production remains the default when no environment is selected", () => {
  assert.equal(resolveFirebaseEnvironment(""), "production");
  assert.equal(resolveFirebaseEnvironment("?source=bookmark"), "production");
});

test("only the explicit firebase=staging query selects staging", () => {
  assert.equal(resolveFirebaseEnvironment("?firebase=staging"), "staging");
  assert.equal(resolveFirebaseEnvironment("?firebase=production"), "production");
  assert.equal(resolveFirebaseEnvironment("?firebase=STAGING"), "production");
});
