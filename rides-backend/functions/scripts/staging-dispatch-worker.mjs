#!/usr/bin/env node
/**
 * Short-lived staging dispatcher for two-device tests.
 *
 * This process talks to the explicitly named STAGING Firestore project using
 * local Application Default Credentials. It is not a deployed Cloud Function.
 * It reuses the exact pure dispatch planner/zone logic used by index.ts.
 */
import { createRequire } from "node:module";
import process from "node:process";

const require = createRequire(import.meta.url);
const { applicationDefault, cert, initializeApp } = require("firebase-admin/app");
const { FieldPath, FieldValue, Timestamp, getFirestore } = require("firebase-admin/firestore");
const { buildCaptainDispatchPlan } = require("../lib/dispatch-plan.js");
const { isDispatchInboxStillEligible } = require("../lib/dispatch-inbox-eligibility.js");
const { getTripEligibleZoneIds, resolveCaptainDispatchLocation } = require("../lib/dispatch-zones.js");

const PRODUCTION_PROJECT_ID = "elmagd-dddd4";
const POLL_INTERVAL_MS = 2000;
const INVITE_TTL_MS = 60_000;
const DISPATCH_RADIUS_KM = 15;
const MAX_CAPTAINS = 20;
const MAX_ONLINE_CAPTAINS_PER_PAGE = 150;

function isAllowedStagingProject(projectId) {
  return projectId === "elmaged-staging-30153"
    || /^elmagd-rides-staging-[a-z0-9-]{4,10}$/.test(projectId);
}

function argValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : "";
}

function requireStagingProject() {
  const argProject = argValue("--project");
  const envProject = process.env.STAGING_PROJECT_ID;
  if (!argProject || !envProject || argProject !== envProject) {
    throw new Error("رفض التشغيل: مرّر --project بقيمة STAGING_PROJECT_ID نفسها.");
  }
  if (!isAllowedStagingProject(argProject) || argProject === PRODUCTION_PROJECT_ID) {
    throw new Error("رفض التشغيل: معرّف Firebase غير صالح أو يشير إلى مشروع الإنتاج.");
  }
  if (argValue("--confirm-staging") !== argProject) {
    throw new Error("رفض التشغيل: أعد كتابة معرّف Staging في --confirm-staging للتأكيد.");
  }
  return argProject;
}

function timestampMs(value) {
  if (value && typeof value.toMillis === "function") return value.toMillis();
  if (value instanceof Date) return value.getTime();
  return Number.NaN;
}

function serviceAreasFromSnapshot(snapshot) {
  return snapshot.docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      center: data.center,
      radiusKm: data.radiusKm,
      adjacentZoneIds: Array.isArray(data.adjacentZoneIds) ? data.adjacentZoneIds : [],
      active: data.active === true,
    };
  });
}

async function readOnlineCandidates(db, trip, areas, eligibleZoneIds, nowMs) {
  const queryBase = db.collection("captains")
    .where("availability", "==", "online")
    .orderBy(FieldPath.documentId())
    .limit(MAX_ONLINE_CAPTAINS_PER_PAGE);

  const ids = [];
  let cursor;
  while (true) {
    const page = await (cursor ? queryBase.startAfter(cursor) : queryBase).get();
    if (page.empty) break;
    ids.push(...page.docs.map((doc) => doc.id));
    cursor = page.docs[page.docs.length - 1];
    if (page.size < MAX_ONLINE_CAPTAINS_PER_PAGE) break;
  }

  return Promise.all(ids.map(async (uid) => {
    const [captainSnap, locationSnap] = await Promise.all([
      db.collection("captains").doc(uid).get(),
      db.collection("captainLocations").doc(uid).get(),
    ]);
    const captain = captainSnap.data();
    const location = locationSnap.data();
    const updatedAtMs = timestampMs(location?.updatedAt);
    const serviceZoneIds = Array.isArray(captain?.serviceZoneIds)
      ? captain.serviceZoneIds.filter((id) => typeof id === "string")
      : [];
    const resolved = resolveCaptainDispatchLocation({
      liveLocation: location ? { lat: location.lat, lng: location.lng } : null,
      locationUpdatedAtMs: updatedAtMs,
      nowMs,
      selectedZoneIds: serviceZoneIds,
      eligibleZoneIds,
      areas,
      pickup: trip.pickup,
    });
    return {
      uid,
      serviceZoneIds,
      status: {
        verified: captain?.verificationStatus === "verified",
        online: captain?.availability === "online",
        blocked: captain?.blocked === true,
        location: resolved?.source === "live" ? resolved.location : null,
        locationUpdatedAtMs: resolved?.source === "live" ? resolved.locationUpdatedAtMs : Number.NaN,
      },
    };
  }));
}

async function dispatchOne(db, tripDoc, areas) {
  const initial = tripDoc.data();
  const tripId = tripDoc.id;
  const requestedAtMs = timestampMs(initial.requestedAt);
  const nowMs = Date.now();
  if (initial.state !== "requested" || initial.captainId != null
      || !Number.isFinite(requestedAtMs) || requestedAtMs > nowMs
      || nowMs - requestedAtMs > INVITE_TTL_MS
      || !initial.pickup || !Number.isFinite(initial.pickup.lat) || !Number.isFinite(initial.pickup.lng)) {
    return 0;
  }

  const eligibleZoneIds = getTripEligibleZoneIds(initial.pickup, areas);
  if (!eligibleZoneIds.length) return 0;

  const candidates = await readOnlineCandidates(db, initial, areas, eligibleZoneIds, Date.now());
  const ranked = buildCaptainDispatchPlan({
    tripId,
    state: initial.state,
    captainId: initial.captainId,
    pickup: initial.pickup,
    requestedAtMs,
    vehicleType: initial.vehicleType,
    eligibleZoneIds,
  }, candidates, Date.now(), INVITE_TTL_MS, DISPATCH_RADIUS_KM, MAX_CAPTAINS);
  if (!ranked.length) return 0;

  const tripRef = db.collection("trips").doc(tripId);
  const markerRef = db.collection("dispatchWorkerState").doc(tripId);
  return db.runTransaction(async (tx) => {
    const [liveTripSnap, markerSnap] = await Promise.all([tx.get(tripRef), tx.get(markerRef)]);
    if (!liveTripSnap.exists || markerSnap.exists) return 0;
    const liveTrip = liveTripSnap.data();
    if (liveTrip.state !== "requested" || liveTrip.captainId != null) return 0;

    const currentCandidates = await Promise.all(ranked.map(async (entry) => {
      const captainRef = db.collection("captains").doc(entry.captainUid);
      const locationRef = db.collection("captainLocations").doc(entry.captainUid);
      const [captainSnap, locationSnap] = await Promise.all([tx.get(captainRef), tx.get(locationRef)]);
      const captain = captainSnap.data();
      const location = locationSnap.data();
      const updatedAtMs = timestampMs(location?.updatedAt);
      const serviceZoneIds = Array.isArray(captain?.serviceZoneIds)
        ? captain.serviceZoneIds.filter((id) => typeof id === "string")
        : [];
      const resolved = resolveCaptainDispatchLocation({
        liveLocation: location ? { lat: location.lat, lng: location.lng } : null,
        locationUpdatedAtMs: updatedAtMs,
        nowMs: Date.now(),
        selectedZoneIds: serviceZoneIds,
        eligibleZoneIds,
        areas,
        pickup: liveTrip.pickup,
      });
      return {
        uid: entry.captainUid,
        serviceZoneIds,
        status: {
          verified: captain?.verificationStatus === "verified",
          online: captain?.availability === "online",
          blocked: captain?.blocked === true,
          location: resolved?.source === "live" ? resolved.location : null,
          locationUpdatedAtMs: resolved?.source === "live" ? resolved.locationUpdatedAtMs : Number.NaN,
        },
      };
    }));

    const entries = buildCaptainDispatchPlan({
      tripId,
      state: liveTrip.state,
      captainId: liveTrip.captainId,
      pickup: liveTrip.pickup,
      requestedAtMs,
      vehicleType: liveTrip.vehicleType,
      eligibleZoneIds,
    }, currentCandidates, Date.now(), INVITE_TTL_MS, DISPATCH_RADIUS_KM, MAX_CAPTAINS);

    if (!entries.length) return 0;
    for (const entry of entries) {
      const inboxRef = db.collection("captainDispatchInbox")
        .doc(entry.captainUid).collection("items").doc(tripId);
      const { captainLocationUpdatedAtMs, ...minimalPayload } = entry;
      tx.set(inboxRef, {
        ...minimalPayload,
        captainLocationUpdatedAt: Timestamp.fromMillis(captainLocationUpdatedAtMs),
      });
    }
    tx.create(markerRef, {
      tripId,
      processedAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + INVITE_TTL_MS),
      invitedCount: entries.length,
      worker: "local-staging",
    });
    return entries.length;
  });
}

async function revokeUnavailableInbox(db, areas) {
  // Restrict cleanup to the dedicated dispatch inbox hierarchy. A broad
  // collectionGroup("items") scan could otherwise delete unrelated app items
  // that happen to lack expiresAtMs.
  const inboxOwners = await db.collection("captainDispatchInbox").listDocuments();
  let removed = 0;

  for (const ownerRef of inboxOwners) {
    const inbox = ownerRef.collection("items");
    const base = inbox.orderBy(FieldPath.documentId()).limit(250);
    let cursor;

    while (true) {
      const page = await (cursor ? base.startAfter(cursor) : base).get();
      if (page.empty) break;

      const deletions = [];
      for (const item of page.docs) {
        const data = item.data();
        const tripId = typeof data.tripId === "string" ? data.tripId : "";
        let eligible = false;
        if (tripId && Number.isFinite(data.expiresAtMs) && data.expiresAtMs > Date.now()) {
          const [tripSnap, captainSnap, locationSnap] = await Promise.all([
            db.collection("trips").doc(tripId).get(),
            db.collection("captains").doc(ownerRef.id).get(),
            db.collection("captainLocations").doc(ownerRef.id).get(),
          ]);
          const trip = tripSnap.data();
          const captain = captainSnap.data();
          const location = locationSnap.data();
          const locationUpdatedAtMs = timestampMs(location?.updatedAt);
          const invitationLocationMs = timestampMs(data.captainLocationUpdatedAt);
          eligible = isDispatchInboxStillEligible({
            trip: tripSnap.exists ? {
              tripId,
              state: trip?.state,
              captainId: trip?.captainId ?? null,
              pickup: trip?.pickup,
              requestedAtMs: timestampMs(trip?.requestedAt),
            } : null,
            captain: captainSnap.exists ? {
              uid: ownerRef.id,
              verified: captain?.verificationStatus === "verified",
              online: captain?.availability === "online",
              blocked: captain?.blocked === true,
              serviceZoneIds: Array.isArray(captain?.serviceZoneIds) ? captain.serviceZoneIds : [],
            } : null,
            location: locationSnap.exists && Number.isFinite(locationUpdatedAtMs) ? {
              lat: location?.lat,
              lng: location?.lng,
              updatedAtMs: locationUpdatedAtMs,
            } : null,
            inbox: {
              tripId,
              captainUid: ownerRef.id,
              expiresAtMs: data.expiresAtMs,
              // Revalidate against the latest GPS fix. The rule keeps the old
              // invitation unreadable until this trusted refresh is committed.
              captainLocationUpdatedAtMs: locationUpdatedAtMs,
            },
            areas,
            nowMs: Date.now(),
            radiusKm: DISPATCH_RADIUS_KM,
            inviteTtlMs: INVITE_TTL_MS,
          });
          if (eligible && invitationLocationMs !== locationUpdatedAtMs) {
            await item.ref.update({ captainLocationUpdatedAt: location.updatedAt });
          }
        }
        if (!eligible) deletions.push(item.ref);
      }

      for (let i = 0; i < deletions.length; i += 450) {
        const batch = db.batch();
        deletions.slice(i, i + 450).forEach((ref) => batch.delete(ref));
        await batch.commit();
        removed += Math.min(450, deletions.length - i);
      }

      cursor = page.docs[page.docs.length - 1];
      if (page.size < 250) break;
    }
  }

  return removed;
}

async function main() {
  const projectId = requireStagingProject();
  // Prefer operator-managed Application Default Credentials (ADC). This
  // matches the runbook and avoids storing service-account private keys.
  // A JSON key is supported only as an explicit fallback for controlled CI.
  const rawServiceAccount = process.env.FIREBASE_STAGING_SERVICE_ACCOUNT_JSON;
  let credential;
  if (rawServiceAccount) {
    let serviceAccount;
    try {
      serviceAccount = JSON.parse(rawServiceAccount);
    } catch {
      throw new Error("تعذر التشغيل: FIREBASE_STAGING_SERVICE_ACCOUNT_JSON ليس JSON صالحًا.");
    }
    if (serviceAccount.project_id !== projectId
        || typeof serviceAccount.client_email !== "string"
        || typeof serviceAccount.private_key !== "string") {
      throw new Error("رفض التشغيل: بيانات اعتماد Firebase لا تطابق مشروع Staging المحدد أو تفتقد الحقول المطلوبة.");
    }
    credential = cert(serviceAccount);
  } else {
    credential = applicationDefault();
  }

  const app = initializeApp({
    projectId,
    credential,
  }, "elmagd-rides-skyhost-staging-dispatcher");
  const db = getFirestore(app);
  let stopping = false;
  let busy = false;
  let timer;

  const stop = () => {
    stopping = true;
    if (timer) clearTimeout(timer);
    process.stdout.write("\nتم إيقاف موزّع Staging المحلي.\n");
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);

  process.stdout.write(`تشغيل موزّع Staging المحلي على المشروع: ${projectId}\n`);
  process.stdout.write("لن يتم الاتصال بمشروع الإنتاج. لإيقافه اضغط Ctrl+C.\n");

  const tick = async () => {
    if (stopping || busy) return;
    busy = true;
    let dispatched = 0;
    let revoked = 0;
    try {
      const now = Date.now();
      const [areasSnap, tripsSnap] = await Promise.all([
        db.collection("serviceAreas").where("active", "==", true).get(),
        db.collection("trips")
          .where("state", "==", "requested")
          .where("requestedAt", ">=", Timestamp.fromMillis(now - INVITE_TTL_MS))
          .orderBy("requestedAt", "asc")
          .limit(100)
          .get(),
      ]);
      const areas = serviceAreasFromSnapshot(areasSnap);
      for (const tripDoc of tripsSnap.docs) dispatched += await dispatchOne(db, tripDoc, areas);
      revoked = await revokeUnavailableInbox(db, areas);
      if (dispatched || revoked) {
        process.stdout.write(`موزّع محلي: دعوات جديدة=${dispatched}، دعوات ملغاة/منتهية=${revoked}\n`);
      }
    } catch (error) {
      process.stderr.write(`خطأ في دورة الموزّع: ${error?.message ?? String(error)}\n`);
    } finally {
      busy = false;
      if (!stopping) timer = setTimeout(tick, POLL_INTERVAL_MS);
    }
  };

  await tick();
}

main().catch((error) => {
  process.stderr.write(`تعذر تشغيل موزّع Staging: ${error?.message ?? String(error)}\n`);
  process.exitCode = 1;
});
