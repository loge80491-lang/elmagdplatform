const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const worker = path.resolve(__dirname, "../scripts/staging-dispatch-worker.mjs");
const validTestId = "elmagd-rides-staging-abcd";

function runWorker(projectId, envProjectId = projectId) {
  const env = { ...process.env };
  if (envProjectId === null) delete env.STAGING_PROJECT_ID;
  else env.STAGING_PROJECT_ID = envProjectId;
  return spawnSync(process.execPath, [
    worker,
    "--project", projectId,
    "--confirm-staging", projectId,
  ], { env, encoding: "utf8" });
}

test("local dispatcher refuses to start without explicit STAGING_PROJECT_ID", () => {
  const result = runWorker(validTestId, null);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /رفض التشغيل/);
});

test("local dispatcher refuses the known production project", () => {
  const result = runWorker("elmagd-dddd4");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /رفض التشغيل/);
});

test("local dispatcher refuses project IDs outside the staging namespace", () => {
  const result = runWorker("some-other-project-123");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /رفض التشغيل/);
});
