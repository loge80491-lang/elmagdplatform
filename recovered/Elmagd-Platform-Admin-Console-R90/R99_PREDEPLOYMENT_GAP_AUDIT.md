# R99 — Mobility pre-deployment gap audit

Date: 2026-12-26; refreshed by read-only staging verification on 2026-12-27
Repository: `loge80491-lang/elmagdplatform`
Branch: `ops/export-r90-source`
Base implementation: R98, commit `b447004c7d7944115e1d6693a227cf1772e9be67`

## Verification completed

Latest-head GitHub Actions runs for PR head `3a2d9fb20150002a451c272ae0e0fd908bdd20e9`:
- PR validation run `52022290964`: success. PostgreSQL migrations, syntax/unit tests, PostgreSQL release checks, and API container build all completed successfully.
- Release preflight run `52022290920`: success. Disposable PostgreSQL 17 migrations, live PostgreSQL integration suite, and API container build all completed successfully.
- These are CI/preflight checks, not a live deployment or provider-backed acceptance test.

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
5. Login is password-based; phone OTP/SMS is not implemented. Captain document workflow code exists, but migration 020, private bucket, credentials, exact staging CORS, encryption, lifecycle/retention policy, and provider-backed upload tests are not provisioned.
6. Notifications are authenticated in-app polling, not push/SMS. Incident reports go to the admin queue and do not call emergency services. Automatic cancellation-fee charging is absent.
7. No live ride with real rider/captain accounts, physical devices, and an external routing provider has been performed.

## Release decision

Keep PR #2 in Draft. Do not merge to `main`, publish the WordPress ride page as a working service, or describe the service as launched until the API is deployed, the staging runtime is configured, administrator-controlled pricing is set, private document storage is verified, and a live end-to-end acceptance test passes.

Hosting provider selection and payment method remain deliberately deferred to the final pre-publication step, as agreed with the project owner.
