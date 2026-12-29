# Firebase Functions 16 — Preservation Baseline

Status: protected baseline for the Staging REST experiment.
Branch: `experiment/rides-staging-rest-api`
Recorded CI commit: `ff2702829b1688b4b3c89a7fe23c0433384ffd4e`
Recorded successful CI run: `52624139746`
CI workflow: `.github/workflows/rides-backend-checks.yml`

## Immutable callable surface

The original callable exports in `rides-backend/functions/src/index.ts` were verified as exactly these 16 functions:

1. `createTrip`
2. `acceptTrip`
3. `advanceTrip`
4. `updateCaptainLocation`
5. `requestCaptainAccess`
6. `updateCustomerLocation`
7. `setCaptainAvailability`
8. `offerPrice`
9. `respondToOffer`
10. `saveContactPhone`
11. `getTripContacts`
12. `adminOverview`
13. `adminSetCaptainStatus`
14. `adminSetAccountBlocked`
15. `adminSetCommission`
16. `adminConfirmWalletTopUp`

## Source integrity reference

At the time this baseline was recorded, the Git blob SHA for
`rides-backend/functions/src/index.ts` was:

`9aa3ff695ec6b8b30686b6f6221688ac4c21eb71`

Do not edit, delete, rename, replace, or change the behavior of these callable exports
as part of the REST migration. Any future adapter must reuse the existing business
logic and preserve authentication, authorization, validation, Firestore transaction
boundaries, idempotency, event writes, and error semantics.

## Files and settings to preserve

Treat the following as part of the original Functions configuration and rollback
surface; inspect before any proposed change and do not remove or silently regenerate:

- `rides-backend/functions/src/index.ts` and all imported helper modules.
- `rides-backend/functions/package.json` and lockfile.
- `rides-backend/firebase.json`.
- `rides-backend/firestore.rules` and `rides-backend/firestore.indexes.json`.
- Existing Firebase Functions runtime, region, secrets/config declarations,
  triggers, schedules, retry settings, memory/timeouts, and deployment configuration.
- Existing emulator and integration tests.

The callable Functions path remains the rollback/reference path. REST work must be
isolated behind a separate transport adapter and must not switch the client default
or delete the callable implementation.

## Safety boundary

- Staging only; exact target project ID must be `elmagd-rides-staging`.
- No Firebase Functions deployment, no Production changes, no billing activation,
  no paid service creation, and no automatic merge.
- Do not claim any of the 16 operations passed REST/Staging until each has a
  separately evidenced end-to-end test.
- The successful CI run above validates the current build/unit/emulator test workflow;
  it is not a REST-on-Staging acceptance result.
