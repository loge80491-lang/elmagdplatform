// Run locally with GOOGLE_APPLICATION_CREDENTIALS pointing to a privately stored service-account JSON.
// This is an explicit, privileged bootstrap for one existing Firebase Auth email.
// Never commit the credential file or run this against a project other than elmagd-dddd4.
const admin = require("firebase-admin");

const PROJECT_ID = "elmagd-dddd4";
const email = String(process.env.ELMAGD_ADMIN_EMAIL || "").trim().toLowerCase();
if (!email) throw new Error("Set ELMAGD_ADMIN_EMAIL to the administrator email.");

admin.initializeApp({
  credential: admin.credential.applicationDefault(),
  projectId: PROJECT_ID
});

(async () => {
  const auth = admin.auth();
  const db = admin.firestore();
  const user = await auth.getUserByEmail(email);
  const canonicalEmail = String(user.email || "").trim().toLowerCase();
  if (!canonicalEmail || canonicalEmail !== email) {
    throw new Error("Firebase Auth returned an account whose email does not match ELMAGD_ADMIN_EMAIL.");
  }

  // Firestore is the source of truth used by the dashboard, security rules, and callable functions.
  // This service-account-only script is the sole provisioning path; client rules deny all writes.
  const adminRef = db.collection("adminUsers").doc(user.uid);
  await db.runTransaction(async tx => {
    const existing = await tx.get(adminRef);
    const previous = existing.exists ? existing.data() : {};
    tx.set(adminRef, {
      email: canonicalEmail,
      role: "admin",
      enabled: true,
      createdAt: previous.createdAt || admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });
  });

  // Keep the legacy custom claim in sync; authorization still checks adminUsers.
  await auth.setCustomUserClaims(user.uid, {
    ...(user.customClaims || {}),
    admin: true
  });

  console.log("Admin registry and custom claim provisioned for UID:", user.uid);
  console.log("Sign out and sign in again to refresh the Firebase ID token.");
})().catch(error => {
  console.error("Admin bootstrap failed:", error);
  process.exitCode = 1;
});
