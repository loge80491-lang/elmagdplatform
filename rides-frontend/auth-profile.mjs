export function resolveLoginProfile({ userProfile = null, captainProfile = null, selectedRole = "customer" } = {}) {
  // A UID must never resolve to two different account types.
  if (userProfile && captainProfile) {
    return { action: "conflict", role: null };
  }

  if (userProfile) {
    if (userProfile.role !== "customer") {
      return { action: "role-mismatch", role: userProfile.role ?? null };
    }
    if (selectedRole !== "customer") {
      return { action: "role-mismatch", role: "customer" };
    }
    return { action: "use", role: "customer", profile: userProfile };
  }

  if (captainProfile) {
    if (captainProfile.role !== "captain") {
      return { action: "role-mismatch", role: captainProfile.role ?? null };
    }
    if (selectedRole !== "captain") {
      return { action: "role-mismatch", role: "captain" };
    }
    return { action: "use", role: "captain", profile: captainProfile };
  }

  if (selectedRole === "customer") {
    return { action: "create-customer", role: "customer" };
  }
  return { action: "missing", role: selectedRole };
}
