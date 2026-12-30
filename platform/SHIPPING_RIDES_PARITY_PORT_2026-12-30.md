# Shipping app — smart transport parity port

Date: 2026-12-30
Target branch: work/shipping-rides-parity-20261230

## Scope
This branch selectively ports the independent Shipping API, its isolated PostgreSQL schema and migrations, its integration tests, its shipping PWA assets, its Capacitor Android wrapper, and its CI workflows from the previous shipping development line.

No files from the Rides Firebase Functions package are copied into Shipping as-is. Rides callable functions operate on trips/captains and Firestore collections; Shipping uses a separate PostgreSQL service and carrier/courier ownership model. The reusable engineering patterns are carried over in Shipping-native form: authenticated actor identity, role/tenant checks, atomic transactions, idempotency, append-only event/audit records, state-transition constraints, rate limits, session revocation, privacy-scoped location, outbox delivery, isolated database migrations, integration tests, and staging APK CI.

## Imported components
- `platform/shipping-api/`: standalone HTTP API, schema migrations, migration runner, admin bootstrap, durable outbox worker, and five focused test suites.
- `platform/backend/public/shipping-app/`: shipping PWA UI, styles, manifest, icon, and service worker from the shipping development line.
- `platform/backend/shipping-android/`: Capacitor wrapper and web preparation script.
- `.github/workflows/shipping-atomic-lifecycle.yml`: disposable PostgreSQL CI, migration isolation/privilege/lifecycle/auth/outbox tests.
- `.github/workflows/shipping-android-apk.yml`: staging/debug APK build only.

## Critical integration gate
The PWA/Capacitor client must not be switched to the isolated API until every client route, request payload, response shape, authentication flow, and error state has passing contract tests. See `platform/shipping-api/CLIENT_MIGRATION_GATE.md`. The existing API base and production/hosting configuration are intentionally not changed by this port.

## Explicitly not done
- No deployment to production or staging.
- No Firebase project, billing, secrets, or service account changes.
- No change to the Rides app, its Firebase Functions, or its branches.
- No database migration applied to any live database.
- No push provider or SMS/OTP provider configured.
- No claim that the isolated API is production-ready.

## Next validation
Run the shipping API syntax checks and all disposable-database tests in GitHub Actions. Review the client migration gate, then add/complete PWA contract tests before any API-base change. Build a debug APK artifact only after client/API contract parity is proven.
