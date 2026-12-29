# Callable Integration Coverage Audit

Audited against `rides-backend/functions/src/index.ts` and
`rides-backend/functions/test/functions-integration.test.cjs` on
`experiment/rides-staging-rest-api`.

## Current CI evidence

- Commit: `c86d09612b7b090b84ebd12165cb8ba0d2872426`
- Run: `52624566125`
- Result: successful build, unit tests, Firestore rules tests, and Firebase Emulator integration tests.
- Emulator project: `demo-elmagd-rides`; this is not a real Staging deployment.

## Original callable inventory and integration-test references

| Callable | References in integration test | Current evidence |
|---|---:|---|
| createTrip | 9 | Emulator integration suite |
| acceptTrip | 2 | Emulator integration suite; legacy direct acceptance remains disabled |
| advanceTrip | 9 | Emulator integration suite |
| updateCaptainLocation | 3 | Emulator integration suite |
| requestCaptainAccess | 2 | Emulator integration suite |
| updateCustomerLocation | 4 | Emulator integration suite |
| setCaptainAvailability | 1 | Emulator integration suite |
| offerPrice | 4 | Emulator integration suite |
| respondToOffer | 3 | Emulator integration suite |
| saveContactPhone | 3 | Emulator integration suite |
| getTripContacts | 3 | Emulator integration suite |
| adminOverview | 2 | Emulator integration suite |
| adminSetCaptainStatus | 1 | Emulator integration suite |
| adminSetAccountBlocked | 2 | Emulator integration suite |
| adminSetCommission | 1 | Emulator integration suite |
| adminConfirmWalletTopUp | 1 | Emulator integration suite |

These counts are static source references, not independent test-case counts and
not proof that every branch, permission failure, retry, conflict, or idempotency
condition has its own assertion. The integration file groups behavior into four
scenarios; additional dedicated per-operation REST acceptance tests are still
required.

## Staging identity blocker

The current staging-related configuration is inconsistent with the approved
target:
- `rides-frontend/firebase-config.staging.js` and current safety tests reference
  `elmaged-staging-30153`.
- `staging-dispatch-worker.mjs` allows that legacy ID and a patterned family of
  IDs beginning `elmagd-rides-staging-`.
- `deploy-staging-firestore.mjs` uses the same legacy/pattern allowance.
- The approved target is the exact project ID `elmagd-rides-staging`.

Do not run either staging helper or connect a client until the exact Firebase
project identity and its dedicated Admin identity are independently verified.
Before any staging deployment, update the allowlist and tests to accept only the
exact approved ID, and verify no Production project can pass the guard.

## No changes to original Functions

This audit does not modify callable implementations, their helper modules,
Firebase deployment settings, or Production. Keep the callable path intact as
the rollback path.
