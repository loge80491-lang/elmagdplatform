import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(process.cwd(), "..");
const source = resolve(root, "rides-frontend");
const target = resolve(process.cwd(), "www");

// Rides must never use the Shipping Firebase project or live production data
// as a substitute for an isolated rides staging environment.
const stagingConfig = await readFile(resolve(source, "firebase-config.staging.js"), "utf8");
const projectId = stagingConfig.match(/projectId\\s*:\\s*["']([^"']+)["']/)?.[1];
const expectedProjectId = process.env.ELMAGD_RIDES_STAGING_PROJECT_ID;

if (!expectedProjectId) {
  throw new Error(
    "Blocked: set ELMAGD_RIDES_STAGING_PROJECT_ID only after provisioning a dedicated Firebase project for رحلات المجد."
  );
}
if (!projectId || projectId !== expectedProjectId) {
  throw new Error(
    `Blocked: rides staging config projectId (${projectId ?? "missing"}) does not match the explicitly approved isolated rides project (${expectedProjectId}).`
  );
}
if (["elmaged-staging-30153", "elmagd-dddd4"].includes(projectId)) {
  throw new Error("Blocked: refusing to package rides against Shipping Firebase or live production Firebase.");
}

await mkdir(target, { recursive: true });
await cp(source, target, { recursive: true, force: true });
await writeFile(resolve(target, "firebase-config.js"), stagingConfig, "utf8");

const indexPath = resolve(target, "index.html");
let html = await readFile(indexPath, "utf8");
const guard = `<script>if(!new URLSearchParams(location.search).has("firebaseEnv")){history.replaceState(null,"",location.pathname+"?firebaseEnv=staging"+location.hash);}else if(new URLSearchParams(location.search).get("firebaseEnv")!=="staging"){document.documentElement.innerHTML="<body dir='rtl'>تم رفض تشغيل نسخة الاختبار خارج بيئة Staging.</body>";throw new Error("Staging-only APK");}</script>`;
html = html.replace("<head>", "<head>" + guard);
await writeFile(indexPath, html, "utf8");
console.log(`Prepared rides staging Android assets for isolated Firebase project: ${projectId}`);
