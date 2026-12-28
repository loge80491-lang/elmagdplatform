# Secure Dispatch Cutover Status

**Last verified:** 2026-12-28  
**Branch:** `experiment/firestore-direct-backend`  
**Verified head:** `13f0beebaff2b09ee851cf58d206312bb52ad46d`  
**PR:** [#10](https://github.com/loge80491-lang/elmagdplatform/pull/10) — Draft, open, unmerged.

## Current implementation status

The experimental branch now contains the trusted dispatch implementation and the captain inbox client cutover. This supersedes earlier design-only statements in the historical audit/specification documents.

- A Firestore create trigger builds a per-captain minimal inbox item from authoritative trip/captain/location records.
- Eligibility is checked server-side: approved, online, unblocked, fresh captain location, requested/unassigned trip, and pickup within 15 km.
- Inbox payloads are allowlisted; they contain trip ID, captain UID, pickup coordinates, request/expiry timestamps, and optional vehicle type. They do not include destination or customer contact details.
- Inbox reads are owner-only; client create/update/delete of inbox entries are denied.
- A trip update trigger revokes inbox entries when the trip is assigned or closed.
- The captain client subscribes to its own inbox rather than querying full open-trip documents.
- Offer creation requires the captain's matching, unexpired inbox entry and rechecks current captain/trip/location eligibility.
- The customer remains the only party that can select an offer and assign the trip. Selection fixes the offered price and closes competing pending offers.

## Automated verification

For verified head `85fc6a03ea8beb3f13c9b60def61b8335ca44f0c`, the following GitHub Actions runs completed successfully on 2026-12-28:

- `Elmagd Rides CI` — run `52287043397`.
- `Elmagd Platform R90 preflight` — run `52287043357`.
- `Rides backend checks` — run `52287043395`.

The Rides backend job completed its TypeScript build, unit tests, Firestore Rules tests, and Functions integration tests. The integration log confirms the dispatch-trigger test passed, including the eligible-within-15-km and outside-radius negative cases. The reported emulator suite result is 21/21 passed, 0 failed.

This is emulator/CI evidence only. It does not prove physical GPS behavior, device notification delivery, or production runtime behavior.

## Remaining verification and release gates

1. **Two-device field test:** customer and captain devices, including request creation, inbox arrival, offer submission, customer selection, trip lifecycle, and completion.
2. **Movement and permission tests:** captain moves outside 15 km, location permission is denied/disabled, location becomes stale, captain goes offline or is blocked, and the inbox item is revoked/cleared.
3. **Security review:** client-reported GPS is not cryptographically trustworthy; assess spoofing/rate limits and ensure no sensitive trip data is exposed before customer selection.
4. **TTL cleanup:** no Firestore TTL policy is configured in `firebase.json`; decide whether TTL is needed for cleanup and configure it separately. TTL is cleanup only, never the authorization control. Inbox expiry and revocation checks must continue to enforce access.
5. **Billing/deployment decision:** Cloud Functions deployment requires a supported billing plan. No Blaze activation, paid resource, Firebase rules/functions deployment, or production rollout is authorized.
6. **Release approval:** keep PR #10 Draft and unmerged until field tests, security review, cost decision, and explicit release approval are complete.

## Production boundary

- No Firebase rules or functions have been deployed by this work.
- No Firebase Blaze upgrade or paid provisioning has been performed.
- No production branch merge, WordPress page change, or MEP change has been made.
- The dispatcher has passed emulator integration tests, but remains unapproved for production until the field tests and release gates above pass.


## GPS expiry read hardening — 2026-12-28

- The trip-position read rule now requires the stored `expiresAt` to be a timestamp strictly later than `request.time`, in addition to active-trip membership. An expired position is therefore denied at read time even if asynchronous Firestore TTL cleanup has not removed it.
- The Firestore Rules emulator test now seeds an expired position and asserts that both trip participants are denied when reading it, while valid unexpired positions remain readable.
- Commits: rules `ad62243bf1cb8d2c427ed32baae187f008e75955`; regression test `a1a4f3291d06ba2d1f29a4fd2ee6a35adbcf583b`.
- **CI verified:** all checks completed successfully for head `13f0beebaff2b09ee851cf58d206312bb52ad46d` on 2026-12-28:
  - `Rides backend checks` run `52288413467` — build, unit tests, Firestore Rules and emulator integration job passed.
  - `Elmagd Rides CI` run `52288413451` — verification job passed, including Firestore rules/callable integration tests and frontend/admin syntax checks.
  - `Elmagd Platform R90 preflight` run `52288413515` — release preflight passed, including disposable PostgreSQL integration and API container build.
- The GPS expiry read-hardening is therefore CI-verified. This does not replace the two-device field test or prove production GPS/runtime behavior. No TTL policy or live Firebase setting was changed.
