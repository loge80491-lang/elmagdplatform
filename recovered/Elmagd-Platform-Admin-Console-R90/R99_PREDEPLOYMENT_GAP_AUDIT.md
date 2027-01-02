# R99 — Mobility pre-deployment gap audit

Date: 2026-12-27; refreshed by latest-head CI and read-only staging verification
Repository: `loge80491-lang/elmagdplatform`
Branch: `ops/export-r90-source`
Base implementation: R98, commit `b447004c7d7944115e1d6693a227cf1772e9be67`

## Verification completed

Latest successful code-validation runs were executed for code head `aabc1b2772c96cb11609085de3fbff88d80d9ea8`:
- Push validation run `52029866056` (run 255): success.
- PR validation run `52029870627` (run 257): success.
- Release preflight run `52029870624` (run 126): success, including disposable PostgreSQL 17 migrations, the live PostgreSQL integration suite, and API container build.
- The tested changes add PostgreSQL integration coverage for expired-offer redispatch to the next eligible captain and HTTP rejection of duplicate cash-receipt confirmation. These checks ran against disposable CI databases, not the Neon staging branch. They are not a live deployment or provider-backed acceptance test.

Earlier full R98 integration evidence remains:
- `npm run check && npm test`: 262 tests, 262 passed, 0 failed, 0 skipped.
- PostgreSQL integration coverage included atomic trip acceptance, nearest-captain dispatch, API lifecycle, rate limiting, and commission idempotency/immutability.

## Staging database read-only audit (2026-12-27)

Neon project `floral-hat-73661236`, branch `r90-staging-preflight` (`br-small-snow-bg49v0hq`), database `neondb`:
- Branch state: `ready`; it is a non-default, unprotected staging branch.
- Core mobility tables/functions are present.
- `mobility_fare_settings`: 0 rows. No fare formula is configured.
- Active mobility commission: exactly 1 row at 5.00% EGP, effective from 2026-12-26; do not create a duplicate row.
- Admin actors: 0. No administrator is provisioned.
- Actors, trips, offers, captain-presence rows, and commission-ledger rows: 0 in this branch.
- Migration `020_captain_documents.sql` is not applied: `public.partner_documents` does not exist.
- Neon object storage is enabled, but the branch has no buckets.
- Read-only privilege check found no table grants to `PUBLIC`, `anon`, or `authenticated` on the inspected public schema tables.
- The inspected tables have PostgreSQL row-level security disabled. This is not evidence of public exposure by itself because the checked roles have no table grants; the API must remain the only access path, and runtime DB credentials must never reach the browser.
- All checks above were read-only; no database rows or schema were changed.

## Remaining launch blockers

1. No deployed API service or public staging API URL exists. The connected Render workspace currently lists no services. Previous free-service creation was rejected because billing information is required; do not bypass billing.
2. Runtime values `DATABASE_URL`, `JWT_SECRET`, and a real operator-managed `OSRM_BASE_URL` must be supplied securely by the eventual host. CI routing uses a local stub, not a live routing provider.
3. Provision the initial administrator through the documented secure one-time procedure, then configure and verify fare settings in staging. The existing 5% mobility commission must be preserved.
4. The current customer UI accepts coordinates manually (with a browser current-location shortcut); it does not yet provide an embedded place-search map. Rider tracking polls coordinates and opens an external map link; it does not render a moving marker on an embedded map.
5. Login is password-based; phone OTP/SMS is not implemented. Captain document workflow implementation and automated tests (R108–R114) are committed, including private S3-compatible POST upload policy, object verification, immutable server-side finalization, admin review, and a transactional two-document approval gate. Migration 020 remains unapplied; no private bucket, credentials, exact staging CORS, lifecycle/retention policy, or provider-backed upload acceptance test is provisioned.
6. Notifications are authenticated in-app polling, not push/SMS. Incident reports go to the admin queue and do not call emergency services. Automatic cancellation-fee charging is absent.
7. No live ride with real rider/captain accounts, physical devices, and an external routing provider has been performed.

## Mobility lifecycle edge-case verification (2026-12-27)

- Added a PostgreSQL integration test that expires a captain offer while preserving the offer timestamp constraint, runs `dispatch_expired_mobility_offers()`, and verifies the next eligible captain receives a fresh offer.
- Extended the HTTP trip lifecycle integration to confirm a second cash-received request returns HTTP 409 after the first successful confirmation.
- The new tests passed on disposable PostgreSQL CI. They do not create or alter real trips, actors, fare settings, or commission settings in Neon.

## Stale GPS callback isolation on trip switch (2026-12-27)

- A final lifecycle review found a race: a geolocation callback already queued by the browser for a previously active trip could run after the captain switches to another trip. Without a trip-identity guard, that stale callback could enqueue old-session coordinates under the new active trip.
- Added `queueCaptainLocation(tripId, pos)`, which ignores callbacks unless their captured trip ID still matches the active trip. The geolocation error callback is also scoped to the matching active trip.
- Added executable Node VM regression tests proving a late callback from the old trip cannot change the pending point or sequence, while a callback for the current trip is accepted.
- Tested application/test code head: `130c5b6e4771ddad0468aecd1808bc8eb7ccb7fe`.
- Push validation run `52031217310` and PR validation run `52031220082`: success. `npm run check && npm test`: 310 passed, 0 failed. PostgreSQL integration, migrations/release checks, and API container build succeeded.
- R90 preflight run `52031220033`: success, including disposable PostgreSQL 17 migrations, live PostgreSQL integration suite, and API container build.
- This protects against stale callbacks during in-app trip switching; it does not provide background GPS guarantees while the operating system suspends the browser.

## Foreground resume GPS refresh (2026-12-27)

- Added a `visibilitychange` handler: when the captain returns to the foreground during an active trip, the portal requests a fresh GPS fix with `maximumAge: 0`, stores it as the newest pending point, and immediately attempts delivery.
- The handler is gated by active trip, online state, geolocation availability, and visible document state; stale callbacks for a different trip are ignored.
- Added executable Node VM tests for fresh foreground GPS acquisition and for no-op behavior while hidden/offline.
- Initial CI attempt exposed a test harness boundary error (`document is not defined`) because the extracted send helper accidentally included browser lifecycle code. This was a test-isolation defect; the test extraction boundary was corrected. The foreground tests themselves passed on that initial attempt.
- Corrected code/test head: `9821eff3469be31a512adcc662a5b0e5498574bf`.
- Push validation run `52031059834` and PR validation run `52031065362`: both success. Main validation: 308 passed, 0 failed; PostgreSQL integration passed; migration/release checks and API container build succeeded.
- R90 preflight run `52031065450`: success. Disposable PostgreSQL 17 migrations and live PostgreSQL integration suite passed; API container build succeeded.
- These are CI/browser-logic tests. They do not prove background GPS execution while the browser is suspended, physical-device location permissions, OS battery policy, or real mobile network behavior.

## Browser tracking reconnect retry hardening (2026-12-27)
- Added dynamic Node VM tests for the extracted browser flush helper: offline state retains the pending point without making a request; a transient request failure retains it; a later successful retry clears it; concurrent flush calls do not overlap; and completion of an older request cannot clear a newer point.
- Final test commit: `2994bebe60d651eb7f80864ab4c6cf54f202a3be`; GitHub Actions run `52030742099` (run 274): success. `npm run check && npm test`: 306 passed, 0 failed; PostgreSQL integration, migrations/release checks, and API container build succeeded on disposable CI infrastructure.


- Updated the captain trip-location watcher to retain the newest unsent GPS point rather than discarding it after a failed HTTP request.
- Added online/offline browser event handling: on reconnect, the pending point is retried immediately; while a point remains pending, a bounded five-second retry loop attempts delivery. A single-flight guard prevents overlapping location POST requests, and a sequence check prevents an older in-flight response from clearing a newer GPS point.
- Stopping sharing, ending the trip, or logging out clears the pending point and retry interval.
- Added portal regression checks for pending-point retention, online/offline listeners, retry scheduling, in-flight serialization, sequence protection, and cleanup.
- Tested code commit: `34f7755ac1f7ed428411377ac28e44738b2fcbaa`.
- GitHub Actions push validation run `52030507867` (run 269): success. `npm run check && npm test`: 304 passed, 0 failed. PostgreSQL migration/release checks and API container build also succeeded. The PostgreSQL integration suite passed on disposable CI PostgreSQL.
- The browser tests are source-level regression assertions, not a simulated browser/network integration test. No physical-device GPS permission cycle, real mobile network outage, or deployed staging ride has been exercised.

## Concurrent dispatch and tracking recovery verification (2026-12-27)

- Added a PostgreSQL integration test using two independent database sessions and two requested trips. The first dispatch keeps its selected captain-presence row locked while the second dispatch runs; `SKIP LOCKED` must route the second trip to a different eligible captain. Both resulting offers are checked as active and distinct.
- Extended the HTTP trip lifecycle test to send a later captain-location update after a simulated transient delivery gap, then verify the customer-facing location endpoint returns the newest coordinates and a strictly newer timestamp.
- The first validation attempt exposed a test-fixture cleanup issue: the test tried to delete actor rows referenced by append-only `service_events`. This was a test-only cleanup defect, not a dispatch or application failure. The fixture cleanup now expires its synthetic offers, cancels its synthetic trips, marks test captains offline, and suspends the synthetic actors without mutating append-only audit records.
- Final validation commit: `167adae9424ecb48fa953a56e3f2fa9e6aef05c3`.
- GitHub Actions push validation run `52030273905` (run 262): success. `npm run check && npm test`: 302 passed, 0 failed; the PostgreSQL integration suite, including the concurrent-dispatch test, passed. PostgreSQL release checks/migrations and API container build also succeeded.
- These checks ran on disposable CI PostgreSQL, not Neon staging. The location recovery test verifies API acceptance of a resumed update; it does not simulate a physical device losing/reacquiring GPS or a deployed network outage.

## R114 implementation verification (2026-12-27)

- `backend/src/document-storage.js` implements provider-neutral S3-compatible signed POST uploads, short-lived private previews, server-side encryption headers, bounded reads, checksum/signature checks, and object cleanup.
- `backend/src/server.js` keeps document operations fail-closed when storage configuration is absent and requires both identity and vehicle documents to be verified before captain approval.
- Automated tests cover storage configuration, file constraints/signatures, document routes/UI, and the database transaction boundary.
- This source review does not replace provider-backed staging tests. Do not apply migration 020 or enable uploads until private storage, credentials, CORS, encryption, and retention/lifecycle controls are ready.

## Release decision

Keep PR #2 in Draft. Do not merge to `main`, publish the WordPress ride page as a working service, or describe the service as launched until the API is deployed, the staging runtime is configured, administrator-controlled pricing is set, private document storage is verified, and a live end-to-end acceptance test passes.

Hosting provider selection and payment method remain deliberately deferred to the final pre-publication step, as agreed with the project owner.

## GPS request lock continuity during trip switching (2026-12-27)

- Lifecycle review found that starting location sharing for a new trip reset the global in-flight request lock even when a previous trip's location POST had not settled. That could permit overlapping requests across trip sessions; the old request's `finally` could also release the lock while a newer request was active.
- Removed the premature lock reset. The single-flight lock now remains held until the original request's `finally` executes; the old response still cannot clear a pending point belonging to a different trip because the trip-ID and sequence guards remain in place.
- Added a dynamic Node VM regression test proving a new trip waits for the previous request to settle, the old response cannot clear the new trip's pending point, and the new point sends after lock release. Added a source assertion preventing the share-location handler from resetting the lock.
- Code commits: portal fix `4ebcad5d725f42c719a187841301a1b92bab9ee4`; test `8b6d6c30357bfe06e0e4b41911ce29a4df31488a`.
- CI status at audit update: no workflow run was yet returned for the test commit. Treat the change as committed but **not CI-verified** until a push/PR workflow run completes.
- No browser/device, staging ride, database, hosting, or production changes were performed.

## CI follow-up: trip-switch lock regression test harness (2026-12-27)

- First run for the trip-switch lock fix (run `52031468577`) completed with failure at the test step. The TAP output showed 306 passed, 0 failed, and 6 cancelled; downstream PostgreSQL release checks and API image build were skipped.
- Log inspection isolated the issue to the new test harness: its mocked API left the second request unresolved, so Node cancelled the test and dependent pending tests. This was not an application assertion failure.
- Corrected the mock so the first request remains deferred while the second request resolves normally. Test fix commit: `50377f9c533453464815b9de0703a827a92e1245`.
- Re-run status must be checked before claiming this change verified. No production, Neon, hosting, or deployment changes.


## CI verification: captain GPS lifecycle cleanup (2026-12-27)

- CI run `52031732296` (run 296) completed successfully for the GPS cleanup code and regression tests.
- Node TAP result: 307 tests, 306 passed, 0 failed, 0 cancelled, 1 skipped.
- PostgreSQL migrations and release checks completed successfully; API Docker image build completed successfully.
- The API location endpoint was reviewed: it accepts captain updates only for the authenticated trip captain and only while the trip state is `accepted`, `arriving`, or `in_progress`; it validates latitude/longitude ranges and applies a 20-per-minute rate limit. Terminal trips reject location writes with HTTP 409.
- Browser source review confirms stale callbacks from a previous trip are ignored by the trip-ID guard, logout clears the geolocation watch and retry timer, and server-side terminal-state gating remains authoritative.
- This verifies automated code and disposable CI PostgreSQL only. It does not verify physical-device background GPS, OS permission revocation, real network transitions, or a deployed staging trip.
- No Neon data, fare/commission settings, hosting, production deployment, merge, or migration 020 was changed.

## Captain GPS cleanup on cancellation and terminal trip state (2026-12-27)

- Added a shared `stopCaptainLocationSharing(tripId)` cleanup helper. It clears the browser geolocation watch, pending GPS point, and retry timer only for the matching active trip; it deliberately does not release the global in-flight request lock while an older HTTP request is still pending.
- Applied cleanup after a successful explicit trip cancellation, after captain terminal status transitions (`completed` / `cancelled`), and when a refreshed captain trip list no longer contains the tracked trip in an active state. Manual stop uses the same helper.
- Added three source regression tests for cancellation/terminal-state cleanup, refreshed-list reconciliation, and preserving the in-flight lock during cleanup.
- Code commit: `5f96cb4bd7f8aaffebcffbbc0c9eaf1d2232d956`; test commit: `5f3c38e5545db01e8da087d44aa055f28ef1f2ea`.
- CI run `52031732296` (run 296) was queued when this audit entry was written. Do not treat this new lifecycle change as verified until the workflow completes successfully.
- This remains browser-code validation only; physical-device background GPS, OS permission revocation, and real network interruption still require device testing. No staging ride, database, hosting, or production changes.


## GPS API coordinate validation hardening (2026-12-27)

- The captain location API now requires JSON number types for latitude and longitude before range checks; values such as `null` and numeric strings are rejected rather than coerced to valid-looking coordinates.
- PostgreSQL-backed HTTP integration tests now verify null and numeric-string coordinates return HTTP 400, and location writes after trip completion return HTTP 409.
- Code commit: `4c778b90bc536881a41451b950592cbe72af8e7a`; test commit: `0fe3dccb88b78c66661e70c0c0bcfa64f41ce867`.
- Push CI run `52032063963` (run 301) completed successfully. The PostgreSQL-backed test suite passed 315/315; the standalone release-check suite passed 306 with 0 failures and 1 intentional skip because it runs with `TEST_DATABASE_URL` unset; PostgreSQL migration/release checks and API container build completed successfully.
- No live Neon data or fare/commission configuration was changed.

## GPS watch-generation protection (2026-12-27)

- A further race was found: clearing a browser geolocation watch does not guarantee that an already queued callback will never arrive. A callback from an old watch could match the same trip ID if sharing was stopped and immediately restarted for that same trip.
- Added a monotonically increasing watch-generation token. Watch callbacks and foreground-resume callbacks must match both the active trip ID and generation; stop/logout invalidates the prior generation.
- Added dynamic regressions for a late callback from an old watch after same-trip restart and a late foreground GPS response after same-trip restart.
- Code commit: `a60799373decb3dbbc0ceca9cc7d3c27c87c99e5`; test commit: `55054347f382076c2ce4097235164397ea83b528`.
- Latest CI run `52032141557` (run 305) is in progress; do not treat generation-guard tests as verified until it completes.


## CI verification: GPS watch-generation protection (2026-12-27)

- CI run `52032141557` (run 305) completed successfully on the watch-generation implementation and its tests.
- Main syntax/unit test suite: 317 passed, 0 failed, 0 cancelled. Standalone release-check suite: 308 passed, 0 failed, 1 intentional skip (PostgreSQL integration disabled in that separate invocation). PostgreSQL migrations/release checks and API Docker image build all completed successfully.
- Dynamic tests explicitly passed for ignoring a late callback from a stopped watch after restarting the same trip and ignoring a late foreground GPS response after the same-trip restart.
- The coordinate-type and terminal-trip HTTP integration tests were already verified by run 301; no regressions were introduced by the watch-generation guard.
- Automated CI does not replace physical-device tests for browser suspension, mobile OS permission revocation, battery restrictions, or actual network loss/recovery.
- No Neon data, fare/commission settings, private storage, hosting, production deployment, or merge was changed.


## Pull-request CI confirmation (2026-12-27)

- The pull-request validation run `52032147672` (run 306) also completed successfully on the watch-generation changes.
- TAP results match the push run: 317/317 main tests passed; 308 release checks passed with 0 failures and 1 intentional skip. PostgreSQL migrations/release checks and API container build succeeded.
- This is a second CI confirmation of the same source/test commit. Physical mobile-device and deployed staging acceptance remain outstanding.


## Trip state authorization and captain reassignment location cleanup (2026-12-27)

- API review confirmed trip status updates are conditional on authenticated actor role, ownership/assignment, and current state. Added HTTP integration assertions for customer attempts to advance or complete a trip, captain attempts to skip the pickup/start transition, and customer/captain cancellation attempts after a trip has entered `in_progress`.
- Fixed stale captain-location exposure during captain cancellation/reassignment: the same conditional UPDATE that clears `captain_id` and returns the trip to `requested` now also clears `captain_lat`, `captain_lng`, and `captain_location_at`. This is necessary because the terminal-location trigger does not run when a trip is reassigned to a non-terminal `requested` state.
- Added a PostgreSQL-backed HTTP integration assertion that first writes a captain location, performs captain cancellation/reassignment, and verifies all three location fields are NULL.
- Commits: role/state integration tests `532e5e136006ec91a03c4b0f2b30bcea0e3be339`; server fix `b8d955af7331d80161ddc970ce685becc158e1e3`; reassignment test `f8b4fa85542ff3ef6a3adf019f6055a34ff40f67`.
- Push CI run `52032427075` (run 312) completed successfully: main suite 317 passed, 0 failed, 0 cancelled; release-check suite 308 passed, 0 failed, 1 intentional skip; migrations/release checks and API container build succeeded.
- Pull-request preflight run `52032436076` (run 158) has completed the live disposable PostgreSQL integration suite successfully; API container build is the remaining active step at this audit update.
- No live Neon data, fare/commission settings, storage configuration, hosting, production deployment, merge, or migration 020 was changed.


## Final preflight confirmation for lifecycle and reassignment changes (2026-12-27)

- Pull-request preflight run `52032436076` (run 158) completed successfully, including the live disposable PostgreSQL 17 integration suite and API container build.
- Preflight TAP results: 219/220 main checks passed with 0 failures (one intentional skip because the generic release-check invocation has no `TEST_DATABASE_URL`); separate disposable PostgreSQL integration suite passed 6/6 with 0 failures.
- The live PostgreSQL API integration scenario containing the captain cancellation/reassignment and stale-coordinate assertions completed successfully as part of the integration suite.
- The main branch CI run `52032427075` (run 312) also passed: 317/317 main tests and 308 release checks, 0 failures, 1 intentional skip; migration/release checks and API container build succeeded.
- This is CI validation against disposable PostgreSQL only. It does not represent a deployed staging API or physical phone acceptance test.

## Single-captain concurrent offer exclusivity (2026-12-27)

- Added a disposable-PostgreSQL regression test with one eligible captain and two requested trips.
- The test holds the captain-presence row lock during the first dispatch and verifies a concurrent second dispatch cannot allocate the same captain; after the first transaction commits, the second trip remains blocked while the first offer is live.
- The test then simulates rejection of the first offer and verifies the captain becomes eligible for the second trip, with exactly one live offer remaining.
- Test commit: `fa61a85e6de92cb5f7dfffb6468b9caa68cdebec`.
- Subsequently verified in push run `52032981256` (run 331): the disposable PostgreSQL integration test passed. See the CI verification section below.
- This is a test-only change. No Neon data, fare/commission settings, hosting, migration 020, or production state was changed.

## Dispatch lock-order consistency and concurrent accept/reject regression (2026-12-27)

- A lifecycle review identified inconsistent row-lock order: trip acceptance locked the offer row before updating/locking the trip, while rejection and dispatch locked the trip before changing the offer. Concurrent acceptance and rejection/expiry could therefore form a PostgreSQL deadlock cycle.
- Added migration `021_mobility_accept_lock_order.sql` to make acceptance lock the trip row first and the offer row second, matching dispatch and rejection. The existing R90 migration files remain unchanged; migration 021 is appended after 020 in the migration runner.
- Added a PostgreSQL integration test that deliberately holds the trip lock, starts acceptance in a second session, rejects the offer in the first session, then verifies acceptance resumes and returns `captain_offer_not_active` without a deadlock or partial assignment.
- Also added a one-captain/two-trip concurrency test: simultaneous dispatch cannot issue two live offers to one captain; the second trip stays requested until the first offer is rejected, after which the captain can receive the second offer.
- Code migration commit: `fd019e09eed7c801c1829ebb5bfcd675bae7dbe3`. Integration regression commit: `be12a15d44030dc7df8768a3e37d0bfbf9de42ab`. Migration runner/test registration commits: `b8b2e8972c5ae02402a5a74fbdf601ed830a11e7`, `7f9a6301d79130b19198302caa21f8e99416b6c5`, `b0e4408de304e0a8f23e364c569f17c45a63dfd0`, and `2996bb94ce999d3fe984c2018b852171eb96b61d`.
- The consolidated lock-order and single-captain concurrency changes subsequently passed push run `52032981256` (run 331); see the CI verification section below.
- Migration 021 is code-only until the approved migration process is run against a disposable/staging target. Migration 020 remains a prerequisite and remains unapplied to Neon; no Neon data, fares, commissions, storage, hosting, or production deployment was changed.

## CI verification: dispatch exclusivity and acceptance lock ordering (2026-12-27)

- Push validation run `52032981256` (run 331) completed successfully on the consolidated dispatch changes.
- The disposable PostgreSQL migration job applied `021_mobility_accept_lock_order.sql`; the PostgreSQL integration subtests for single-captain concurrent-offer exclusivity and the acceptance-versus-rejection lock-order race both passed.
- Main suite: 319 passed, 0 failed, 0 skipped. Separate release-check invocation: 308 passed, 0 failed, 1 intentional skip because that invocation has no `TEST_DATABASE_URL`; the PostgreSQL integration suite ran in the dedicated disposable-database job.
- PostgreSQL migration/release checks and API container build completed successfully.
- This verifies the SQL migration and automated integration behavior on disposable CI PostgreSQL. It does not apply migration 020/021 to Neon, provision private storage, or constitute live staging/mobile acceptance.

## Customer cancellation versus concurrent captain acceptance (2026-12-27)

- Added a disposable-PostgreSQL concurrency regression that holds the trip row lock for customer cancellation while a second database session attempts captain acceptance.
- The test commits cancellation and closes the pending offer before allowing acceptance to continue; acceptance must then fail with `trip_unavailable`, and the persisted trip must remain cancelled with no assigned captain and a declined offer.
- Test commit: `8cd8b62cdb3a610a6f501163e79252d4789d46c0`.
- Push CI run `52033227095` (run 334) is queued; do not claim this new race test passed until the PostgreSQL job completes.
- Test uses disposable CI PostgreSQL and leaves production/Neon, fares, commissions, storage, hosting, and deployment untouched.

## CI verification: customer cancellation versus concurrent acceptance (2026-12-27)

- Push validation run `52033227095` (run 334) completed successfully.
- Disposable PostgreSQL applied migration `021_mobility_accept_lock_order.sql`; the new `customer cancellation wins cleanly over a concurrent captain acceptance` integration test passed.
- Main suite: 320 passed, 0 failed, 0 skipped. Separate release-check invocation: 308 passed, 0 failed, 1 intentional skip because that invocation has no `TEST_DATABASE_URL`; the dedicated disposable PostgreSQL integration suite ran and passed.
- PostgreSQL release checks and API container build completed successfully.
- This is automated disposable-CI verification only; it does not mean Neon was migrated, a live API was deployed, or physical device acceptance testing was completed.

## Offline captain acceptance guard (2026-12-27)

- Review of the captain availability UI confirmed an online heartbeat is sent every 30 seconds, and switching availability off first sets `mobility_captain_presence.is_online=false`, then expires outstanding offers.
- Identified a narrow race: a captain could accept an offer after the offline flag was committed but before the availability handler expired the offer row. The acceptance function previously checked approval and offer status but not the current online flag.
- Added migration `022_mobility_accept_requires_online_captain.sql`: after locking the trip and offer in the established order, acceptance now requires the captain presence row to remain online. This preserves the lock-order rule from migration 021 and closes the offline/acceptance race.
- Added a disposable-PostgreSQL integration test that creates a valid live offer, flips the captain offline without yet expiring the offer, and verifies acceptance fails with `captain_not_online` without assigning the trip.
- Migration, runner, and regression test commits: `127f44371044261374084598ad67cfec7bdb99cf`, `8bb626c69c236fe00c30604687a65b32b8d72666`, `78ecba01fa339a0ccab3d3937e408d8540b7f2ad`, `3867738c771598fa0f01176b044d0360442536c2`.
- Verified by push CI run `52033437758` (run 343): disposable PostgreSQL applied migration 022 and the offline-acceptance regression passed. See the CI verification section below.
- No Neon migration, production change, fare/commission modification, storage provisioning, or deployment was performed.

## CI verification: offline captain cannot accept after switching availability off (2026-12-27)

- Push validation run `52033437758` (run 343) completed successfully.
- Disposable PostgreSQL applied `022_mobility_accept_requires_online_captain.sql`; the new offline-captain acceptance integration test passed, confirming that an outstanding offer cannot be accepted after the captain's online flag is false.
- Main suite: 321 passed, 0 failed, 0 skipped. Separate release-check invocation: 308 passed, 0 failed, 1 intentional skip because it had no `TEST_DATABASE_URL`; the dedicated PostgreSQL integration suite ran in the database job.
- PostgreSQL migration/release checks and API container build all succeeded.
- This is automated disposable-CI evidence only. Migration 022 has not been applied to Neon, and no live deployment, physical device test, storage setup, or production operation was performed.


## Fresh captain-presence acceptance and stale-offer redispatch (2026-12-27)

- Added migration `023_mobility_accept_requires_fresh_presence.sql`. The acceptance transaction now requires both `is_online=true` and `last_seen_at > now() - interval '90 seconds'`, matching the dispatch eligibility window. It preserves the trip-before-offer lock order and the existing 30-second offer-expiry check.
- Added PostgreSQL integration coverage proving a captain with a stale heartbeat cannot accept a still-open offer, and that expiry of an offer to a stale captain causes dispatch to select a fresh captain instead.
- Registered migration 023 in the migration runner and disposable PostgreSQL integration migration list; updated the read-only migration-plan assertion to expect 23 migrations.
- Latest full validation: GitHub Actions push run `52033854239` (run 355) completed successfully. Migration application, syntax/unit tests, PostgreSQL release/integration checks, and API container build all succeeded.
- These checks ran on disposable CI PostgreSQL only. Migration 023 has **not** been applied to Neon staging. No Neon rows, fare/commission settings, storage, hosting, production deployment, or live trips were changed.
- Physical phone/browser connectivity and background GPS behavior still require device acceptance testing.


## Independent expired-offer sweep (2026-12-27)

- Added a process-local API timer that calls `dispatch_expired_mobility_offers()` every five seconds, independently of customer/captain page polling. The timer is unreferenced so it does not keep the Node process alive, and it is cleared before the database pool is closed during graceful shutdown.
- Added live API + PostgreSQL integration coverage: create two eligible captains, dispatch to the nearest, expire the offer while the API is running, make no client request, then verify the periodic sweep expires the old offer and creates a live offer for the next captain.
- First test run exposed a fixture-only timestamp constraint violation (expired_at had been moved before offered_at). Corrected the fixture to backdate both timestamps consistently.
- Latest validation: GitHub Actions push run `52034194232` (run 362) completed successfully. Migration application, syntax/unit tests (including the no-client-polling scheduler test), PostgreSQL release/integration checks, and API container build all passed.
- The sweep is only running in the CI API container for these tests; no staging API has been deployed or started. No Neon data, fare/commission settings, storage, hosting, or live trips were changed.
- Multi-instance production behavior still depends on PostgreSQL row locking in the existing dispatch function; the integration coverage validates the single API process and PostgreSQL path, not a multi-replica deployment.


## Concurrent expiry-worker safety (2026-12-27)

- Added PostgreSQL two-session regression coverage that starts two expiry sweepers against the same expired trip offer while the first transaction holds the trip lock.
- Verified the second sweeper waits for the trip lock, observes the first replacement offer, and does not create a duplicate active offer. The trip ends with exactly one live offer.
- GitHub Actions push run `52034354275` (run 365) completed successfully: migration application, syntax/unit tests, PostgreSQL release/integration checks, API container build, and cleanup all passed.
- This verifies concurrent sweeper behavior at the PostgreSQL function/transaction level; it is not a live multi-replica deployment test. No Neon migration/data changes or production deployment were made.


## Sweep worker lifecycle hardening (2026-12-27)

- Serialized timer callbacks within each API process so a slow database sweep cannot overlap another sweep from the same process.
- Graceful shutdown now clears the timer and awaits any in-flight sweep before ending the PostgreSQL pool.
- Existing two-session PostgreSQL concurrency regression continues to verify that multiple processes/sweepers cannot create duplicate active offers for the same trip.
- GitHub Actions push run `52034471048` (run 368) completed successfully: migration application, syntax/unit tests, PostgreSQL release/integration checks, API container build, and cleanup all passed.
- These are CI/container tests only. No staging deployment, Neon migration, production traffic, or real ride operation was performed.


## Captain heartbeat recovery after reconnect and foreground resume (2026-12-27)

- Added a shared `refreshCaptainPresence()` helper to the portal. While captain availability is active, it refreshes the online presence and latest coordinates immediately on browser `online` and when the tab returns to visible, rather than waiting up to the next 30-second heartbeat interval.
- Kept the 30-second periodic heartbeat and added an in-flight guard to avoid overlapping browser geolocation/heartbeat calls.
- Added a generation check so a delayed geolocation callback from an earlier availability session cannot restore presence after the session has been stopped or superseded.
- Added dynamic Node VM tests for: no heartbeat while offline; immediate coordinate refresh after reconnect; and rejection of a late callback after presence generation changes. Updated the prior portal test to assert the new shared helper rather than the old inline interval callback.
- GitHub Actions push run `52034767438` (run 375) completed successfully: migration application, syntax/unit tests, PostgreSQL release/integration checks, API container build, and cleanup all passed.
- This validates client logic in a Node VM and server/database integration in CI; it does not replace physical Android/browser GPS, battery-saver, background-throttling, or real network transition testing.


## Captain presence freshness UI regression verification (2026-12-27)

- Added a portal regression assertion for the 90-second server freshness window and the successful-heartbeat timestamp shown to the captain.
- The first commit contained a malformed test block due to literal escaped newline sequences; corrected the test source in commit `c56a73a6816e26f98f8089758ee9b945d3bd463b`.
- GitHub Actions PR run `52035457471` (run 383) completed successfully. Migration application, syntax/unit tests, PostgreSQL release checks, API container build, and cleanup all passed.
- The successful run is CI evidence only. No Neon migration/data changes, fare/commission changes, storage provisioning, hosting selection, production deployment, or real ride operation occurred.
- Physical Android/browser GPS, background throttling, battery-saver, and real network transition acceptance remain outstanding.


## Captain acceptance versus concurrent assignment hardening (2026-12-27)

- Review found that acceptance checked captain online/fresh state but did not lock the presence row. A dispatch transaction could therefore race with acceptance across different trips, and two separately offered trips could attempt to be accepted by the same captain.
- Added migration `024_mobility_accept_serializes_captain_assignments.sql`: acceptance now locks in the order trip → own offer → captain presence, repeats the 90-second online/freshness gate under that lock, and rejects acceptance when the captain already has another active trip or another unexpired offer.
- Registered migration 024 in the explicit migration runner; updated read-only migration-plan assertions and the PostgreSQL integration migration inventory.
- Added PostgreSQL integration coverage for competing live offers and concurrent acceptance attempts, then verifies one accepted trip is the maximum and that a second acceptance is rejected while the first trip is active. This integration-test addition landed after run 394 and remains pending a CI run.
- Added static regression assertions for the lock and overlapping-assignment guards. The read-only migration-plan test also now explicitly asserts migration 024.
- GitHub Actions PR run `52035848485` (run 394) completed successfully for the migration SQL/runner and then-current unit and PostgreSQL integration suites: migration application, syntax/unit tests, PostgreSQL release/integration checks, API container build, and cleanup all passed. The new concurrent-acceptance integration test and final migration-plan assertion were added after that run and are not claimed as CI-verified yet.
- CI verifies disposable PostgreSQL behavior only. Migration 024 has not been applied to Neon or production; no fare/commission settings, private storage, hosting, deployment, or live ride operations were changed.


## Acceptance lock-order, offline-transition and expiry-race verification (2026-12-27)

- Corrected migration 024's lock order to **trip → captain presence → own offer**. The previous trip → offer → presence order could deadlock against the availability endpoint, which locks the presence row before expiring the captain's offers.
- Added a PostgreSQL two-session regression that holds the captain presence row during an offline transition, starts acceptance concurrently, expires the offer, and verifies acceptance returns `captain_not_online` without a deadlock or assignment.
- Added a PostgreSQL race regression in which expiry dispatch owns the trip lock and expires the offer while acceptance waits; after expiry commits, acceptance returns `trip_unavailable` and the trip remains unassigned.
- GitHub Actions recovered-source run **415** (`52036575265`) completed successfully. The live PostgreSQL integration suite included the concurrent-acceptance and offline-transition lock-order tests; the offline-transition test passed. Overall: 315 passed, 0 failed, 1 intentional skip in the separate no-database release-check invocation. Syntax/unit checks, PostgreSQL release checks, API container build, and cleanup passed.
- GitHub Actions recovered-source run **417** (`52036644944`) completed successfully with the expiry-versus-acceptance regression included. The expiry test passed; overall: 315 passed, 0 failed, 1 intentional skip in the separate no-database release-check invocation. Syntax/unit checks, PostgreSQL integration/release checks, API container build, and cleanup passed.
- Source-validation CI now builds a disposable PostgreSQL schema from the recovered source migrations while explicitly excluding `020_captain_documents.sql`; it verifies that `partner_documents` remains absent until private object storage and its security controls are provisioned.
- These runs use disposable CI PostgreSQL only. Migration 024 has **not** been applied to Neon or production. No fare/commission settings, Neon data, private storage, hosting, live API, or real rides were changed.
- The PR remains Draft and unmerged. Physical-device GPS/background/network acceptance and full end-to-end operational acceptance remain outstanding.


## Recovered-source preflight sequencing correction (2026-12-27)

- Initial supplementary preflight runs `52036645057` (run 224) and `52036649626` (run 225) exposed the same CI workflow-order defect: the recovered-source test command ran before the disposable source database schema was created. The resulting missing-table errors were test-environment setup failures, not application test failures.
- Corrected the step order so the workflow installs dependencies, checks syntax and the read-only migration plan, prepares the disposable source database (excluding migration 020), records only the migrations actually applied, and only then runs the recovered-source test suite.
- GitHub Actions preflight run **228** (`52036816158`) completed successfully after the correction: archive validation, PostgreSQL integration suite, recovered-source validation, and API container build all passed. The recovered-source test output reported **335 passed, 0 failed, 0 skipped**.
- The archive-validation stage retains its isolated disposable-database workflow. The current recovered-source validation stage explicitly excludes `020_captain_documents.sql` and verifies that `partner_documents` is absent. Neither stage changes Neon or production.


## Customer-cancellation location privacy and duplicate-request verification (2026-12-27)

- Customer cancellation now clears `captain_lat`, `captain_lng`, and `captain_location_at` in the same conditional trip update that cancels the trip and invalidates pickup credentials. Historical `captain_id` remains intact for audit; live location data does not.
- Added a PostgreSQL two-session regression for duplicate customer cancellation. Exactly one transaction succeeds, the second sees the terminal state and updates zero rows, one cancellation event is recorded, the active offer is declined, and all pickup-code fields plus live captain coordinates are cleared.
- Extended the HTTP integration workflow to accept a trip, write captain coordinates, cancel it through the customer API, and verify the persisted trip is cancelled with all live coordinates cleared.
- The first CI attempt exposed an overly literal static-test assertion for the cancellation event. The route intentionally selects the event name using a role-based ternary; the assertion was corrected to match the actual implementation. This was a test assertion issue, not an API runtime failure.
- Recovered-source GitHub Actions run **438** (`52037330039`) completed successfully on the corrected test commit. Syntax/unit suite: **316 passed, 0 failed, 1 skipped**. PostgreSQL integration suite, PostgreSQL release checks, API container build, and cleanup all passed. The duplicate-cancellation PostgreSQL regression and HTTP cancellation/location-privacy integration test both passed.
- These tests ran against disposable CI PostgreSQL only. No Neon or production database changes were made; migration 020 remains gated pending private object-storage provisioning. PR #2 remains Draft and unmerged.


## Initial administrator provisioning hardening (2026-12-27)

- Changed `scripts/provision-admin.js` from an upsert that could silently overwrite credentials and reactivate an existing administrator to create-only behavior using `ON CONFLICT(kind,email) DO NOTHING`.
- If the normalized administrator email already exists, provisioning now fails with `admin_already_exists_no_overwrite`; it no longer changes an existing administrator's state, password hash, or token version.
- Added trimmed display-name bounds (2–120 characters), normalized email validation, and moved these input checks before opening the PostgreSQL pool.
- Updated the password-rotation and TLS/provisioning regression tests to assert the create-only contract and ensure no overwrite/reactivation path remains.
- Recovered-source GitHub Actions run **451** (`52037580447`) completed successfully: syntax/unit tests **317 passed, 0 failed, 1 skipped**, PostgreSQL release checks passed, API container build passed, and cleanup passed. The new create-only provisioning test passed.
- This is code/test hardening only. The provisioning script was not executed, no admin actor was created or modified, and no Neon/production data, credentials, or hosting were touched.


## Administrative account-state session revocation (2026-12-27)

- Found that the generic admin account-state route changed `actors.state` without changing `token_version`. A previously issued session was blocked while suspended, but could become valid again if the account was reactivated before the token expired.
- Administrative state changes now increment `token_version`, invalidating all sessions issued before the change. Reactivation therefore requires a fresh login; an old token cannot be resurrected.
- Added HTTP/PostgreSQL integration coverage for the complete lifecycle: authenticate customer, suspend via admin API, verify the old token is rejected, reactivate via admin API, verify the same old token remains rejected, then verify a fresh login works.
- The first integration attempt exposed a PostgreSQL enum/text parameter-type mismatch (SQLSTATE `42804`) in the generic account-state route. Added explicit `record_state` and `text` casts, then aligned the captain approval and admin-review static regression assertions with the explicit casts. Existing guardrails preventing generic captain approval remain in place.
- Recovered-source GitHub Actions run **478** (`52038215996`) completed successfully: unit/syntax suite **318 passed, 0 failed, 1 skipped**; the HTTP/PostgreSQL integration test for suspend/reactivate session revocation passed; PostgreSQL release checks passed; API container build passed; cleanup passed.
- No Neon or production account was changed. The tests used disposable CI PostgreSQL. PR #2 remains Draft and unmerged.


## Administrative suspension and dispatch-test isolation (2026-12-27)

- Confirmed the R119 acceptance-versus-suspension PostgreSQL regression was leaving its synthetic customer trip in `requested` state after suspending the captain. The later HTTP integration test correctly dispatched the oldest pending request to its newly-online captain, so its assumption that the captain would receive the new test trip was invalid.
- Added deterministic teardown for the R119 race fixture: cancel its synthetic trip, expire its offers, clear captain presence, and suspend the synthetic actors. The scheduled-expiry fixture cleanup was also made atomic and follows trip-before-offer lock order.
- Added failure-only dispatch diagnostics to the HTTP integration assertion so future failures report presence freshness, actor state, active assignments, pending offers, and the associated customer/trip.
- Recovered-source GitHub Actions run **521** (`52040678911`) completed successfully: full test suite **342 passed, 0 failed, 0 skipped**; PostgreSQL integration subtests passed; cleanup succeeded.
- R90 preflight run **338** (`52040678943`) completed successfully: live disposable PostgreSQL integration suite **6/6 passed**, source migration validation passed, API container build passed, and cleanup succeeded.
- The fix is limited to test-fixture isolation and diagnostics; no production dispatch logic or migration behavior was changed. No Neon/production data, fares/commission, private storage, hosting, or live rides were touched. PR #2 remains Draft and unmerged.


## Captain suspension reapproval gate and acceptance-first race coverage (2026-12-27)

- Reviewed migration 025, the admin actor-state route, dispatch/acceptance migrations, and the PostgreSQL/HTTP integration coverage.
- The admin state route now explicitly rejects a direct generic transition of a captain to `approved` with HTTP 409 and `captain_reapproval_requires_document_verification`. This keeps captain reapproval behind the document-verification workflow; the generic state route cannot bypass that gate.
- Added an HTTP integration assertion that a suspended captain remains suspended after the rejected reapproval attempt.
- Added a two-session PostgreSQL regression for the opposite concurrency interleaving: acceptance acquires the trip/actor locks and commits first; the administrative suspension lock query must then observe the accepted trip and reject suspension rather than suspending the captain. The earlier regression covers suspension winning first.
- The new race test and reapproval assertion are committed, but their GitHub Actions runs are still queued. They are **not yet verified as passing** and must remain pending in the release checklist.
- Existing suspension behavior remains: active accepted/arriving/in-progress trips block suspension; pending offers are expired and redispatch is attempted; captain presence is taken offline and coordinates are cleared; administrative state changes increment token_version. No production or Neon database was changed.
- PR #2 remains Draft and unmerged. Migration 020 remains gated; no API hosting, deployment, live rides, or fare/commission changes were performed.


## Unified seven-gate mobility readiness checklist (2026-12-27)

This checklist consolidates the seven requested readiness groups into one release decision. A single green CI run is not sufficient to declare live-operation readiness; gates requiring external providers, real devices, or a deployed environment remain explicitly blocked until evidence exists.

| Gate | Scope | Current evidence | Status |
|---|---|---|---|
| 1 | Source, syntax, unit, migration and package validation | Previous recovered-source run 521: 342 passed, 0 failed, 0 skipped; latest-head runs 52041630345 and 52041630367 are queued | Pending latest-head CI |
| 2 | End-to-end trip lifecycle: request, dispatch, accept, pickup, progress, completion/cancellation | PostgreSQL/HTTP integration coverage exists, including cancellation privacy, pickup-code invalidation, duplicate cancellation and cash confirmation | Automated coverage exists; latest-head rerun pending |
| 3 | Dispatch concurrency and GPS recovery | Two-session dispatch/acceptance/expiry/offline races, fresh-presence rules, stale callback isolation, retry/reconnect and foreground refresh regression tests | Automated coverage exists; physical network behavior not proven |
| 4 | Authentication, authorization and account security | Session revocation, create-only admin provisioning, captain approval/document gate, rate limiting and suspension/acceptance race coverage | Automated coverage exists; latest-head rerun pending |
| 5 | Load, throughput and soak testing | No controlled load/soak run or measured capacity/SLO report is recorded in this audit | Not run |
| 6 | Real Android/browser devices, GPS permissions, background behavior and mobile networks | No physical-device acceptance run is recorded | Not run |
| 7 | Backup/restore and operational recovery | Backup/restore scripts and automated safety checks exist; no witnessed restore drill against a dedicated disposable staging target is recorded | Partially covered; restore drill pending |

### Single-run reporting contract

- The source/CI portion is executed as one consolidated release decision, with each automated group reported separately and any failed group blocking a green result.
- Gates 5–7 cannot be truthfully marked green by source-level tests alone. They require a controlled load environment, physical devices, and a dedicated disposable restore target respectively.
- The private captain-document migration 020 remains excluded until private object storage, credentials, access policy, retention and provider-backed acceptance are configured.
- No test may create real customer rides, change live fare/commission settings, modify Neon production data, or deploy a public API.
- The release decision remains **NOT READY** while any required gate is pending, not run, or blocked.

### Latest-head CI snapshot

At this audit update, PR head `03a5491787df26bc0ee5db2f570b7d2768e79073` has two pull-request workflow runs:
- `52041630345` — recovered-source validation: queued.
- `52041630367` — R90 archive preflight: queued.

No success or failure is inferred from a queued run. Recheck both runs and update this matrix only from completed evidence.
