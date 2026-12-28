# Captain pre-selection data exposure — current security status

**Verified:** 2026-12-28  
**Branch:** `experiment/firestore-direct-backend`  
**Reviewed head:** `2616ba8b9d4bf99957268df50961611a10648787`  
**PR:** [#10](https://github.com/loge80491-lang/elmagdplatform/pull/10) — Draft, open, unmerged.

> This document supersedes the earlier pre-implementation audit below. The earlier findings described an older state of this experimental branch and must not be read as the current implementation status.

## Current disposition

The two original pre-selection exposure findings are addressed in the current source reviewed at the head above:

1. **Destination and customer details are not part of the captain's pre-selection inbox projection.** The typed allowlist in `rides-backend/functions/src/dispatch-contract.ts` contains only trip ID, captain UID, pickup coordinates, request/expiry timestamps, and optional vehicle type/distance. Unknown top-level fields and extra nested pickup keys are rejected by the client-side payload validator.
2. **A non-member captain cannot read the authoritative full trip document before selection.** The current Firestore rules tests assert that even a verified nearby captain is denied `getDoc(trips/{tripId})` before selection. The broad open-trip query is also denied.
3. **The captain client subscribes only to its own `captainDispatchInbox/{uid}/items` collection.** It renders the approximate pickup and vehicle type, not destination or customer contact details.
4. **Inbox ownership and write authority are restricted.** A captain can read only their own inbox. Client create/update/delete writes are denied. The local staging worker uses Firebase Admin credentials to provision the per-captain entries.
5. **The offer path rechecks current captain status and trip state.** Customer choice remains the only path that assigns the trip and closes competing offers.

## Verification evidence

For commit `2616ba8b9d4bf99957268df50961611a10648787`, the following GitHub Actions runs completed successfully:

- Rides backend checks — run `52306991225`: TypeScript build/unit tests and Firestore Emulator security/integration tests passed.
- Elmagd Platform R90 preflight — run `52306991209`: release preflight passed.
- Elmagd Rides CI — run `52306991207`: frontend/admin syntax, Firebase config validation, rules and callable integration checks passed.

The workflow jobs and their steps were inspected; each reported a successful conclusion. This is CI/Emulator evidence, not a live Firebase or device test.

## Remaining verification and release gates

- **Two-device Staging test:** still not performed. Verify customer request, worker dispatch, captain inbox, offer submission, customer selection, trip lifecycle, and completion on separate devices.
- **Live Spark access:** not verified. The local worker has not been run against `elmaged-staging-30153` from an authorized local environment.
- **Credentials:** the worker requires local Application Default Credentials and explicit matching Staging project confirmations. Never place service-account keys or credentials in chat or commit them.
- **Location trust:** browser GPS is client-reported and can be spoofed; evaluate abuse/rate limits before real operation.
- **Stale/expired/revoked inbox:** automated validation and cleanup exist, but field tests must cover location staleness, movement outside 15 km, offline/blocked captains, and expired invitations.
- **Billing:** Cloud Functions deployment is not available on Firebase Spark. The selected no-Blaze test path is the short-lived local Admin SDK worker. Do not deploy Functions or upgrade billing without explicit approval.

## Strict non-changes

- No Firebase rules, indexes, Functions, or worker were deployed to Firebase.
- No Firebase Blaze upgrade or paid resource was enabled.
- No production Firebase project or rules were changed.
- PR #10 remains Draft and unmerged; PR #11 remains separate and unmerged.
- No WordPress `/rides/` page, MEP content, or production site was changed.
