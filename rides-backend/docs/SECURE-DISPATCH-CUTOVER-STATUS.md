# Secure Dispatch Cutover Status — Spark staging path

**Last verified:** 2026-12-28  
**Branch:** `experiment/firestore-direct-backend`  
**Verified head:** `442a830d6eb7f48fc48f13b3ce3c1f4298e4a58b`  
**PR:** [#10](https://github.com/loge80491-lang/elmagdplatform/pull/10) — Draft, open, unmerged.

## Current implementation

The experimental branch contains a secure, minimal per-captain dispatch inbox and a short-lived local Staging dispatcher for the Firebase Spark test plan.

- The captain frontend listens only to `captainDispatchInbox/{captainUid}/items`, constrained by the authenticated captain UID, exact current GPS timestamp, and invitation expiry.
- The server-written inbox payload contains trip ID, captain UID, pickup point, request/expiry timestamps, the captain GPS snapshot timestamp, and optional vehicle type/distance. It excludes destination, customer phone, customer identity, private notes, and payment data.
- Direct inbox document reads and offer writes require a verified, online, unblocked captain and a fresh GPS timestamp matching the invitation snapshot. Client writes to inbox records remain denied.
- Firestore rules deny non-member captains access to the full requested trip document and deny broad open-trip queries.
- The local worker uses Firebase Admin SDK with local Application Default Credentials. It explicitly validates the Staging project ID and refuses the known production project.
- Dispatch requires a fresh live GPS fix, an active service-zone match, a maximum 15 km radius, a fresh trip request, and at most 20 nearest invitees. Zone-center fallback is intentionally not used for inbox invitations.
- Every two seconds the worker revalidates trip state, captain approval/availability/block status, GPS freshness, current service-zone eligibility, exact distance, and expiry. It refreshes the invitation's GPS snapshot only if the captain remains eligible; otherwise it deletes the invitation.
- Inbox entries expire after 60 seconds. Offer submission rechecks current eligibility. The customer selects the winning offer; competing pending offers are closed atomically.
- **Staging limitation:** Firestore cannot prove the dynamic captain/location documents inside a collection-list query. The list rule is therefore owner-only; the client filters by current GPS snapshot and expiry, and the local worker performs two-second revocation. This is acceptable only for the controlled staging test and is not a production trusted dispatch API.
- Cloud Functions source may exist in the repository, but Cloud Functions are **not** deployed or usable on Firebase Spark. The agreed Spark test path is the local worker only.

## Automated verification on current head

The following Actions runs for `442a830d6eb7f48fc48f13b3ce3c1f4298e4a58b` completed successfully on 2026-12-28:

- `Rides backend checks` — run `52313766902`; TypeScript build and unit tests passed; Firestore Emulator security/integration suite passed **22/22**.
- `Elmagd Platform R90 preflight` — run `52313777816`; release preflight passed.
- `Elmagd Rides CI` — run `52313777937`; CI verification passed.

These are automated CI/Emulator results. They do not establish live Firebase access, local worker execution, push notification delivery, or a successful two-device ride.

## Remaining gates

1. Apply the Firestore rules and composite index to the separate Spark staging project using the guarded explicit-project command; no deployment has been performed by this work.
2. Run the short-lived local worker against `elmaged-staging-30153` from an authorized local environment.
3. Perform the complete two-device Staging test: customer request, captain receipt, offer, customer selection, atomic winner, lifecycle transitions, GPS movement beyond 15 km, stale GPS, offline/blocked captain, and invitation expiry/revocation.
4. Recheck the pre-selection data boundary on the actual devices and inspect network responses.
5. Keep the worker stopped outside the test session. Do not treat staging as production-ready; the list-query limitation requires a trusted server API before launch.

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
