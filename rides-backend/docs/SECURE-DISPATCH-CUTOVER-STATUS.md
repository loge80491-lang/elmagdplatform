# Secure Dispatch Cutover Status — Spark staging path

**Last verified:** 2026-12-28  
**Branch:** `experiment/firestore-direct-backend`  
**Verified head:** `2616ba8b9d4bf99957268df50961611a10648787`  
**PR:** [#10](https://github.com/loge80491-lang/elmagdplatform/pull/10) — Draft, open, unmerged.

## Current implementation

The experimental branch contains a secure, minimal per-captain dispatch inbox and a short-lived local Staging dispatcher for the Firebase Spark test plan.

- The captain frontend listens only to `captainDispatchInbox/{captainUid}/items`.
- The inbox payload allowlist contains trip ID, captain UID, pickup point, request/expiry timestamps, and optional vehicle type/distance. It excludes destination, customer phone, customer identity, private notes, and payment data.
- Firestore rules allow each captain to read only their own inbox and deny client writes to inbox records.
- Firestore rules deny non-member captains access to the full requested trip document and deny broad open-trip queries.
- The local worker uses Firebase Admin SDK with local Application Default Credentials. It explicitly validates the Staging project ID and refuses the known production project.
- The worker applies approved/online/unblocked status, fresh location, active service-zone, 15 km radius, request freshness, and a maximum of 20 invitees.
- Inbox entries expire after 60 seconds and are revoked when no longer available.
- Offer submission rechecks current eligibility. The customer selects the winning offer; competing pending offers are closed atomically.
- Cloud Functions source may exist in the repository, but Cloud Functions are **not** deployed or usable on Firebase Spark. The agreed Spark test path is the local worker only.

## Automated verification on current head

The following Actions runs for `2616ba8b9d4bf99957268df50961611a10648787` completed successfully on 2026-12-28:

- `Rides backend checks` — run `52306991225`; build/unit tests and Firestore Emulator security/integration tests passed.
- `Elmagd Platform R90 preflight` — run `52306991209`; release preflight passed.
- `Elmagd Rides CI` — run `52306991207`; verification passed, including Firestore rules/callable integration and frontend/admin syntax/config checks.

These are automated CI/Emulator results. They do not establish live Firebase access, local worker execution, push notification delivery, or a successful two-device ride.

## Remaining gates

1. Run the short-lived local worker against the separate Spark project from an authorized local environment.
2. Perform the complete two-device Staging test, including offer selection, trip states, movement beyond 15 km, stale GPS, offline/blocked captains, and expiry/revocation.
3. Recheck the pre-selection data boundary on the actual devices and inspect network responses.
4. Review GPS spoofing/rate limits and operational controls before any real service.
5. Keep the worker stopped outside the test session.

## Billing and deployment boundary

- Firebase Spark remains the selected test tier.
- Do not deploy Cloud Functions, activate Blaze, create paid resources, or change production Firebase settings without explicit approval.
- No rules/indexes/functions deployment has been performed.
- No production merge or rollout is authorized.

## Other project boundaries

- PR #10 remains Draft and unmerged.
- PR #11 remains separate; its preview-only branch is not yet integrated with this Direct Firestore ride flow.
- No WordPress `/rides/` page, production site, or MEP files/pages/plugins have been touched.
- Hosting/API provider selection remains deferred until the final pre-launch step.
