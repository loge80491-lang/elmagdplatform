# Callable inventory — REST migration contract

Repository: `loge80491-lang/elmagdplatform`
Branch: `experiment/rides-staging-rest-api`
Target project: `elmagd-rides-staging` (exact ID required)
Production project: `elmagd-dddd4` (read-only / no writes)
Status: inventory only; no REST endpoint or client switch is approved yet.

## Source inspection

The source file `rides-backend/functions/src/index.ts` exports exactly 16 Firebase Functions v2 `onCall` operations. The current package has Firebase Admin and Firebase Functions dependencies, but no Express/HTTP server dependency. The existing staging dispatcher is a separate short-lived worker, not the REST implementation.

## One-to-one operation inventory

| # | Callable | Contract area | Security and consistency requirements to carry over |
|---:|---|---|---|
| 1 | `createTrip` | Customer trip creation | Verified customer identity; customer role and blocked check; transaction; deterministic trip ID/requestId; atomic event and location creation; same-request retry is idempotent; conflicting reuse rejected. |
| 2 | `acceptTrip` | Legacy captain acceptance | Preserve explicit disabled behavior; must not accidentally re-enable direct assignment. |
| 3 | `advanceTrip` | Trip state transitions | Participant ownership; allowed transition matrix; request/event idempotency; captain-only non-cancel transitions; accepted-offer and agreed-fare checks; atomic event write. |
| 4 | `updateCaptainLocation` | Captain GPS | Assigned-captain check; active-state check; transaction; validated coordinates. |
| 5 | `requestCaptainAccess` | Captain onboarding | Prevent customer-to-captain conversion; transaction; pending/verified behavior preserved. |
| 6 | `updateCustomerLocation` | Customer GPS | Trip ownership; active-state check; transaction; validated coordinates. |
| 7 | `setCaptainAvailability` | Captain online/offline | Verified captain only; transaction. |
| 8 | `offerPrice` | Captain offer | Verified, online, unblocked captain; dispatch inbox and expiry checks; fresh location/radius eligibility; one offer per captain/trip; requestId idempotency; transaction and revision update. |
| 9 | `respondToOffer` | Customer offer decision | Trip ownership; pending offer; transaction; accepted offer assignment and closure of competing offers; reject/accept event semantics preserved. |
| 10 | `saveContactPhone` | Contact profile | Identity from verified token only; validate/normalize phone; update own customer or captain profile in transaction. |
| 11 | `getTripContacts` | Contact disclosure | Accepted/active trip only; caller must be one of the two trip participants; preserve exact response shape. |
| 12 | `adminOverview` | Admin dashboard | Reuse existing `requireAdmin` policy and exact data aggregation; never trust request role/UID. |
| 13 | `adminSetCaptainStatus` | Admin captain moderation | Admin-only; preserve status validation and transaction behavior. |
| 14 | `adminSetAccountBlocked` | Admin account moderation | Admin-only; preserve target validation and transaction behavior. |
| 15 | `adminSetCommission` | Admin commission config | Admin-only; preserve numeric bounds and existing configuration document semantics. |
| 16 | `adminConfirmWalletTopUp` | Admin wallet operation | Admin-only; preserve transaction, ledger/event semantics and duplicate-confirmation protection. |

## Mandatory implementation design

1. Extract shared operation functions from the existing callable wrappers. Callable wrappers and REST handlers must call the same shared functions; no parallel reimplementation.
2. REST middleware must parse a Bearer Firebase ID token and call Firebase Admin `verifyIdToken` for every protected request. The actor UID and claims must come only from the verified decoded token. Ignore/reject client-provided `uid`, `actorId`, `isAdmin`, and role claims in the body.
3. Preserve each operation's Firestore transaction boundaries, document IDs, event IDs, idempotency keys, error codes, and response shape.
4. Map `HttpsError` semantics to stable HTTP status/code pairs without leaking stack traces or secrets.
5. Test every operation's allowed path, unauthenticated path, wrong-role path, ownership violation, invalid input, duplicate/retry path, and transaction conflict as applicable.
6. No frontend transport change until all 16 REST contracts pass against the exact Staging Firebase project.

## Verified blockers (do not guess around them)

- The inspected frontend file on this work branch contains a placeholder production environment label, not a verifiable Firebase Web App config. The exact Staging Web App `projectId` cannot be established from that placeholder.
- Existing `staging-dispatch-worker.mjs` permits historical ID `elmaged-staging-30153` and a patterned family of IDs; it does not explicitly establish the required exact ID `elmagd-rides-staging`. This guard must be reviewed and narrowed before execution against Firebase.
- No dedicated Staging-only Admin SDK identity or safe secret delivery to Render has been established. GitHub Actions WIF does not automatically grant Render a Google identity.
- Render workspace currently has no service; do not create one until all gates are cleared and the free tier is confirmed.

## Acceptance gate

The REST alternative is not ready until all 16 operations pass the test matrix above on a disposable dataset in project `elmagd-rides-staging`, including token verification, role/ownership rejection, retry/idempotency, concurrent offer selection/acceptance, transaction conflicts, and response/error compatibility. Record cold-start and warm latency. Only then may a Staging-only client adapter be considered.

## Non-negotiable boundaries

- No Firebase Functions deployment.
- No billing activation or paid service.
- No Production project reads/writes for this migration; specifically never target `elmagd-dddd4`.
- No shipping-project changes.
- No service creation before identity, project ID, tests, and free-plan gates pass.
- No automatic merge.
