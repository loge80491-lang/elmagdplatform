#!/usr/bin/env node
/**
 * Build an isolated, local copy of the rides web client with staging-only
 * Firebase Web App settings. The generated directory is never committed.
 */
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../..");
const source = path.join(repoRoot, "rides-frontend");
const output = path.join(repoRoot, "rides-backend/.staging/rides-frontend");
const projectId = process.env.STAGING_PROJECT_ID;
const config = {
  apiKey: process.env.STAGING_API_KEY,
  authDomain: process.env.STAGING_AUTH_DOMAIN,
  projectId,
  storageBucket: process.env.STAGING_STORAGE_BUCKET || "",
  messagingSenderId: process.env.STAGING_MESSAGING_SENDER_ID || "",
  appId: process.env.STAGING_APP_ID,
  ...(process.env.STAGING_MEASUREMENT_ID ? { measurementId: process.env.STAGING_MEASUREMENT_ID } : {}),
};

const isAllowedStagingProject = projectId === "elmaged-staging-30153"
  || /^elmagd-rides-staging-[a-z0-9-]{4,10}$/.test(projectId);
if (!projectId || !isAllowedStagingProject || projectId === "elmagd-dddd4") {
  throw new Error("رفض إنشاء النسخة: STAGING_PROJECT_ID غير صالح أو يشير إلى الإنتاج.");
}
for (const key of ["apiKey", "authDomain", "appId"]) {
  if (typeof config[key] !== "string" || !config[key].trim()) {
    throw new Error(`إعداد Firebase التجريبي ${key} مطلوب.`);
  }
}
if (!config.authDomain.startsWith(projectId + ".")) {
  throw new Error("رفض إنشاء النسخة: authDomain لا يطابق مشروع Staging المحدد.");
}

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(source, output, {
  recursive: true,
  filter: (entry) => !entry.endsWith("firebase-config.example.js"),
});
await writeFile(
  path.join(output, "firebase-config.staging.js"),
  `// Generated locally for the isolated staging client. Do not commit this file.\nexport const firebaseConfig = ${JSON.stringify(config, null, 2)};\n`,
  { mode: 0o600 },
);
process.stdout.write("تم تجهيز نسخة واجهة Staging محلية منفصلة.\n");
process.stdout.write("المشروع المحدد: " + projectId + "\n");
process.stdout.write("المجلد: rides-backend/.staging/rides-frontend\n");
process.stdout.write("لم يتم تعديل أو نسخ إعدادات الإنتاج إلى النسخة الناتجة.\n");
