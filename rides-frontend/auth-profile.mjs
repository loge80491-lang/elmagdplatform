export function resolveLoginProfile({ userProfile = null, captainProfile = null, selectedRole = "customer" } = {}) {
  if (userProfile) {
    if (userProfile.role !== "customer") {
      return { action: "role-mismatch", role: userProfile.role ?? null };
    }
    return { action: "use", role: "customer", profile: userProfile };
  }
  if (captainProfile) {
    return { action: "use", role: "captain", profile: { role: "captain", ...captainProfile } };
  }
  if (selectedRole === "customer") return { action: "create-customer", role: "customer" };
  if (selectedRole === "captain") return { action: "create-captain", role: "captain" };
  return { action: "missing", role: selectedRole };
}
