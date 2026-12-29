import { cp, mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(process.cwd(), "..");
const source = resolve(root, "rides-frontend");
const target = resolve(process.cwd(), "www");
const config = await readFile(resolve(source, "firebase-config.js"), "utf8");
const projectId = config.match(/projectId\s*:\s*["']([^"']+)["']/)?.[1];
const appId = config.match(/appId\s*:\s*["']([^"']+)["']/)?.[1];

if (projectId !== "elmagd-dddd4" || appId !== "1:723405039369:web:c7501bd4cb394f92b295d8") {
  throw new Error("Refusing to build: rides production Firebase configuration does not match elmagd-dddd4.");
}

await mkdir(target, { recursive: true });
await cp(source, target, { recursive: true, force: true });
const copiedConfig = await readFile(resolve(target, "firebase-config.js"), "utf8");
if (!copiedConfig.includes('projectId: "elmagd-dddd4"')) {
  throw new Error("Production Firebase config copy verification failed.");
}
console.log("Prepared Android app with the verified رحلات المجد production Firebase project.");
