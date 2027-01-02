const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { initializeTestEnvironment, assertSucceeds, assertFails } = require("@firebase/rules-unit-testing");
const { doc, getDoc, getDocs, collection, setDoc, updateDoc, serverTimestamp } = require("firebase/firestore");

let env;
test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-elmagd-rides",
    firestore: { rules: fs.readFileSync(path.join(__dirname, "../../firestore.rules"), "utf8") }
  });
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, "adminUsers", "admin-uid"), {
      email: "loge80491@gmail.com", role: "admin", enabled: true
    });
    await setDoc(doc(db, "users", "customer-1"), { displayName: "Customer", role: "customer" });
    await setDoc(doc(db, "captains", "captain-1"), {
      displayName: "Captain", role: "captain", verificationStatus: "pending", availability: "offline"
    });
    await setDoc(doc(db, "trips", "trip-1"), {
      customerId: "customer-1", captainId: null, state: "requested", requestedAt: new Date()
    });
  });
});

test("Firestore-native admin identity is bound to UID and authenticated email", async () => {
  const admin = env.authenticatedContext("admin-uid", { email: "loge80491@gmail.com" }).firestore();
  const spoofedEmail = env.authenticatedContext("admin-uid", { email: "attacker@example.com" }).firestore();
  const ordinary = env.authenticatedContext("ordinary-uid", { email: "ordinary@example.com" }).firestore();
  // Firestore rules allow each signed-in user to read only their own admin record.
  // The app must still validate role, enabled, and email after reading it.
  await assertSucceeds(getDoc(doc(admin, "adminUsers", "admin-uid")));
  await assertSucceeds(getDoc(doc(spoofedEmail, "adminUsers", "admin-uid")));
  await assertSucceeds(getDoc(doc(ordinary, "adminUsers", "ordinary-uid")));
  await assertFails(getDoc(doc(ordinary, "adminUsers", "admin-uid")));
  await assertFails(setDoc(doc(ordinary, "adminUsers", "ordinary-uid"), {
    email: "ordinary@example.com", role: "admin", enabled: true
  }));
});

test("admin can approve captain, block accounts, and change commission with audit", async () => {
  const db = env.authenticatedContext("admin-uid", { email: "loge80491@gmail.com" }).firestore();
  await assertSucceeds(updateDoc(doc(db, "captains", "captain-1"), {
    verificationStatus: "verified", availability: "offline",
    adminUpdatedAt: serverTimestamp(), adminUpdatedBy: "admin-uid"
  }));
  await assertSucceeds(updateDoc(doc(db, "users", "customer-1"), {
    blocked: true, blockedReason: "policy test", blockedAt: serverTimestamp(), adminUpdatedBy: "admin-uid"
  }));
  await assertSucceeds(updateDoc(doc(db, "captains", "captain-1"), {
    blocked: true, blockedReason: "policy test", blockedAt: serverTimestamp(), adminUpdatedBy: "admin-uid"
  }));
  await assertSucceeds(setDoc(doc(db, "adminSettings", "main"), {
    commissionPercent: 7.5, baseFare: 12, perKm: 5, perMinute: 0.5,
    minimumFare: 20, tariffEnabled: false, tariffVersion: "DRAFT-1",
    updatedAt: serverTimestamp(), updatedBy: "admin-uid"
  }, {merge:true}));
  await assertSucceeds(setDoc(doc(db, "adminAudit", "audit-1"), {
    actor: "admin-uid", action: "commission_update", commissionPercent: 7.5, at: serverTimestamp()
  }));
  await assertSucceeds(getDocs(collection(db, "trips")));
});

test("ordinary users cannot administer accounts or commission; wallet credits remain disabled", async () => {
  const ordinary = env.authenticatedContext("ordinary-uid", { email: "ordinary@example.com" }).firestore();
  const admin = env.authenticatedContext("admin-uid", { email: "loge80491@gmail.com" }).firestore();
  await assertFails(updateDoc(doc(ordinary, "captains", "captain-1"), {
    verificationStatus: "verified", availability: "offline",
    adminUpdatedAt: serverTimestamp(), adminUpdatedBy: "ordinary-uid"
  }));
  await assertFails(setDoc(doc(ordinary, "adminSettings", "main"), {
    commissionPercent: 99, updatedAt: serverTimestamp(), updatedBy: "ordinary-uid"
  }));
  await assertFails(setDoc(doc(admin, "wallets", "captain-1"), { balance: 500 }));
  await assertFails(setDoc(doc(admin, "walletLedger", "fake-topup"), {
    captainId: "captain-1", amount: 500, type: "admin_topup"
  }));
});

test.after(async () => { if (env) await env.cleanup(); });
