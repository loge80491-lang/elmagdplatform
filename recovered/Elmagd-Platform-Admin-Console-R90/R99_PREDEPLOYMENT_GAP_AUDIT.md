# R99 — Mobility pre-deployment gap audit

Date: 2026-12-26
Repository: `loge80491-lang/elmagdplatform`
Branch: `ops/export-r90-source`
Base implementation: R98, commit `b447004c7d7944115e1d6693a227cf1772e9be67`

## Verification completed

GitHub Actions run: https://github.com/loge80491-lang/elmagdplatform/actions/runs/52003370225

- The `npm run check && npm test` step completed with 262 tests, 262 passed, 0 failed, 0 skipped.
- Its PostgreSQL integration parent suite passed all six nested checks:
  - migration inventory and critical database objects;
  - atomic single-captain trip acceptance;
  - nearest-captain dispatch and advancement after rejection;
  - HTTP API lifecycle test including registration/login, fare estimate using a local OSRM-compatible stub, trip creation, offer acceptance, incident queue, location update/read, arrival, pickup-code authorization, trip start, completion, cash receipt, commission ledger, bilateral ratings, and terminal-location privacy;
  - shared rate limiter concurrency and expiry;
  - idempotent commission accrual and append-only ledger enforcement.
- Docker image build completed successfully.
- A separate release-check invocation intentionally unsets `TEST_DATABASE_URL`; its one skipped integration test is not a failure and is not counted as the integration run above.

## Staging database read-only audit

Neon project `floral-hat-73661236`, branch `r90-staging-preflight` (`br-small-snow-bg49v0hq`), database `neondb`:

- Required schema migrations and core mobility objects were previously verified present.
- Read-only count query found zero `mobility_fare_settings` rows.
- Read-only count query found zero active mobility commission settings.
- Read-only count query found zero approved admin actors.

No rows were inserted or changed by this audit. Fare and commission rates must be explicitly configured by an authorized administrator; no invented defaults were added.

## Remaining launch blockers

1. No deployed API service or public staging API URL exists. Render blueprint has no resources; prior free-service creation was rejected because billing information is required.
2. Runtime values `DATABASE_URL`, `JWT_SECRET`, and a real operator-managed `OSRM_BASE_URL` must be supplied securely by the eventual host. The CI routing test uses a local stub and does not validate a live routing provider.
3. Provision the initial administrator through the documented one-time secure provisioning process, then configure and verify fare and commission settings in staging.
4. The current customer UI accepts coordinates manually (with a browser current-location shortcut); it does not yet provide an embedded place-search map. Rider tracking polls coordinates and opens an external map link; it does not render a moving marker on an embedded map.
5. Login is password-based; phone OTP/SMS is not implemented. Driver/vehicle document upload and human verification workflow are incomplete.
6. Notifications are authenticated in-app polling, not push/SMS. Incident reports go to the admin queue and do not call emergency services. Automatic cancellation-fee charging is absent.
7. No live ride with real rider/captain accounts, physical devices, and an external routing provider has been performed.

## Release decision

Keep PR #2 in Draft. Do not merge to `main`, publish the WordPress ride page as a working service, or describe the service as launched until the API is deployed, the staging runtime is configured, administrator-controlled pricing is set, and a live end-to-end acceptance test passes.

Hosting provider selection and payment method remain deliberately deferred to the final pre-publication step, as agreed with the project owner.
