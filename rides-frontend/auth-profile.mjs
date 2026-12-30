export function resolveLoginDestination({ isAdmin = false, selectedRole = "customer" } = {}) {
  if (isAdmin) return { action: "admin-dashboard" };
  if (selectedRole === "admin") return { action: "deny-admin" };
  return { action: "customer-captain-app" };
}

export function normalizeEgyptianPhone(rawPhone) {
  let digits = String(rawPhone || "").replace(/\D/g, "");
  if (digits.startsWith("0020")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("01")) return "20" + digits.slice(1);
  if (digits.length === 12 && digits.startsWith("201")) return digits;
  throw new Error("أدخل رقم موبايل مصري صحيحًا يبدأ بـ 01 ويتكون من 11 رقمًا.");
}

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
  return { action: "missing", role: selectedRole };
}
