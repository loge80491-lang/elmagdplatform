import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(process.cwd(), "..");
const source = resolve(root, "rides-frontend");
const target = resolve(process.cwd(), "www");
await mkdir(target, { recursive: true });
await cp(source, target, { recursive: true, force: true });

// This package is strictly a staging QA build. The copied main frontend is
// kept intact except for its public Firebase Web config and the staging guard.
const stagingConfig = await readFile(resolve(source, "firebase-config.staging.js"), "utf8");
await writeFile(resolve(target, "firebase-config.js"), stagingConfig, "utf8");

const indexPath = resolve(target, "index.html");
let html = await readFile(indexPath, "utf8");
const guard = `<script>
(()=> {
  const params = new URLSearchParams(location.search);
  if (!params.has("firebaseEnv")) {
    history.replaceState(null, "", location.pathname + "?firebaseEnv=staging" + location.hash);
  } else if (params.get("firebaseEnv") !== "staging") {
    document.documentElement.innerHTML = "<body dir='rtl'>تم رفض تشغيل نسخة الاختبار خارج بيئة Staging.</body>";
    throw new Error("Staging-only APK");
  }
})();
</script>`;
html = html.replace("<head>", "<head>" + guard);
await writeFile(indexPath, html, "utf8");
console.log("Prepared current-main staging Android web assets.");
