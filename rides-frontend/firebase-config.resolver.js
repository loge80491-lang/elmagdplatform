import { firebaseConfig as productionConfig } from "./firebase-config.js";
import { firebaseConfigStaging } from "./firebase-config.staging.js";

const environmentOverride = new URLSearchParams(window.location.search).get("firebaseEnv");
const isStaging =
  environmentOverride === "staging" ||
  (environmentOverride !== "production" &&
    (window.location.hostname.toLowerCase().includes("staging") ||
     window.location.hostname.toLowerCase().startsWith("staging.")));

export const firebaseEnvironment = isStaging ? "staging" : "production";
export const firebaseConfig = isStaging ? firebaseConfigStaging : productionConfig;
