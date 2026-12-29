const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const deployHelper = path.resolve(__dirname, "../../scripts/deploy-staging-firestore.mjs");
const validStagingId = "elmagd-rides-staging";

function runDeploy(projectId, confirmation) {
  const env = { ...process.env };
  delete env.STAGING_PROJECT_ID;
  delete env.CONFIRM_STAGING_PROJECT_ID;
  if (projectId !== null) env.STAGING_PROJECT_ID = projectId;
  if (confirmation !== null) env.CONFIRM_STAGING_PROJECT_ID = confirmation;
  return spawnSync(process.execPath, [deployHelper], {
    env,
    encoding: "utf8",
  });
}

test("Firestore deploy helper refuses to run without a staging project", () => {
  const result = runDeploy(null, null);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /رفض النشر/);
});

test("Firestore deploy helper refuses the production project", () => {
  const result = runDeploy("elmagd-dddd4", "elmagd-dddd4");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /رفض النشر/);
});

test("Firestore deploy helper refuses IDs outside the staging namespace", () => {
  const result = runDeploy("elmaged-staging-other", "elmaged-staging-other");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /رفض النشر/);
});

test("Firestore deploy helper rejects the legacy staging project and lookalike IDs", () => {
  for (const projectId of ["elmaged-staging-30153", "elmagd-rides-staging-extra"]) {
    const result = runDeploy(projectId, projectId);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /رفض النشر/);
  }
});

test("Firestore deploy helper requires an exact second confirmation", () => {
  const result = runDeploy(validStagingId, "elmagd-rides-staging-other");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /CONFIRM_STAGING_PROJECT_ID/);
});
