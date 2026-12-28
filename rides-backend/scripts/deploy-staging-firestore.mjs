#!/usr/bin/env node
/**
 * Deploy ONLY Firestore rules and indexes to the explicitly confirmed staging
 * Firebase project. Never changes .firebaserc and never deploys Functions.
 */
import { spawnSync } from "node:child_process";
import process from "node:process";

const projectId = process.env.STAGING_PROJECT_ID;
const confirmation = process.env.CONFIRM_STAGING_PROJECT_ID;
const productionProjectId = "elmagd-dddd4";

// Explicitly allow the owner's separately supplied staging project, plus the
// established staging namespace. Keep production blocked independently.
const isAllowedStagingProject = projectId === "elmaged-staging-30153"
  || /^elmagd-rides-staging-[a-z0-9-]{4,10}$/.test(projectId);
if (!projectId || !isAllowedStagingProject || projectId === productionProjectId) {
  throw new Error("رفض النشر: STAGING_PROJECT_ID يجب أن يكون مشروع Staging مستقلًا بالبادئة المعتمدة.");
}
if (confirmation !== projectId) {
  throw new Error("رفض النشر: اجعل CONFIRM_STAGING_PROJECT_ID مساويًا تمامًا لمعرّف Staging.");
}

process.stdout.write("سيتم نشر قواعد وفهارس Firestore فقط إلى: " + projectId + "\n");
process.stdout.write("لن يتم نشر Cloud Functions أو Hosting أو أي موارد إنتاجية.\n");

const result = spawnSync("firebase", [
  "--project", projectId,
  "deploy",
  "--only", "firestore:rules,firestore:indexes"
], { stdio: "inherit", env: process.env });

if (result.error) throw result.error;
if (result.status !== 0) process.exitCode = result.status ?? 1;
