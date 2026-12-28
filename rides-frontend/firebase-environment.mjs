export function resolveFirebaseEnvironment(search = "") {
  const params = new URLSearchParams(search);
  // firebaseEnv is the explicit preview-link parameter; keep firebase as a
  // backwards-compatible alias for existing local test links.
  const selected = params.has("firebaseEnv")
    ? params.get("firebaseEnv")
    : params.get("firebase");
  return selected === "staging" ? "staging" : "production";
}
