export function resolveFirebaseEnvironment(search = "") {
  const params = new URLSearchParams(search);
  return params.get("firebase") === "staging" ? "staging" : "production";
}
