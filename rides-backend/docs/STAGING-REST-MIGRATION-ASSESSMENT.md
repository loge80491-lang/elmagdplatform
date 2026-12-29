# Staging REST API migration assessment

Status: design/implementation gate — no service created and no Production changes.

## Verified source facts
- `rides-backend/functions/src/index.ts` exports Firebase Functions v2 callable handlers via `onCall`.
- `rides-backend/functions/package.json` currently depends on `firebase-admin` and `firebase-functions`; it has no Express dependency.
- `rides-frontend/app.js` imports `getFunctions` and `httpsCallable`, and dispatches calls through `httpsCallable(functions, name)(data)`.
- The backend uses Admin SDK Firestore transactions and server timestamps. Several operations coordinate writes across trips, invitations, events, offers and location documents.
- Existing tests include unit tests for trip state and nearby dispatch, plus emulator integration/rules tests.

## Migration constraints
1. Keep the existing callable implementation and Firebase deployment workflow intact as the rollback baseline.
2. Build the HTTP adapter in a separate directory and expose only explicitly allow-listed operation names.
3. Verify Firebase ID tokens server-side before dispatch. Never accept a UID, role, or admin flag supplied by the client as identity proof.
4. Preserve every existing authorization predicate, Firestore transaction boundary, idempotency key and error condition. Do not replace transactions with independent writes.
5. Keep all Firebase project identifiers explicitly pinned to the Staging project; reject any Production project ID at startup.
6. Frontend changes must be Staging-config-only until the REST service passes integration and latency tests.

## Hosting identity gate
Render does not inherit the GitHub Actions Workload Identity Federation identity. A Render deployment must not be given a service-account private key in source control, build logs, or the mobile/web client. Before deploying Admin SDK code, establish a supported server-side workload identity or a secret-injection path controlled in Render's private Environment settings. No credential has been generated or copied.

## Acceptance gates
- Build and unit tests pass.
- Emulator integration tests cover customer, captain, blocked, unverified and admin roles.
- Duplicate createTrip and repeated state-transition requests remain idempotent.
- Concurrent acceptTrip / respondToOffer tests prove only one captain can be assigned.
- Location writes remain limited to the assigned captain/customer and active trip states.
- Staging frontend can switch back to callable functions without a Production release.
- Measure warm and post-idle cold-start latency from Egypt before deciding whether the free plan is acceptable.

## Current decision
Do not create a Render service yet. The current source is callable, not Express, and an HTTP adapter has not yet been implemented or tested. Creating a service now would produce a non-functional or insecure deployment.


## Latest Staging deployment evidence — 2026-12-29
- GitHub Actions run `52620229719` authenticated successfully through the configured WIF provider.
- The same run built the TypeScript functions successfully and published/verified the Firestore rules release in `elmagd-rides-staging`.
- The first Gen 2 callable deployment, `createTrip`, failed with the exact Google response:
  `403: Read access to project 'elmagd-rides-staging' was denied: please check billing account associated and retry`.
- This is a project billing/access gate, not a WIF authentication failure and not a TypeScript build failure. The logs do not establish that any callable function was deployed.
- The workflow's Firestore Rules step did complete and verify the release. No Production project was targeted.
- The parallel rides CI and Staging APK workflows were still running when this assessment was refreshed; their final outcomes must be checked before declaring the commit fully green.

## Revised implementation decision
Do not create a Render service or switch the frontend yet. The code currently relies on Admin SDK transactional reads/writes, server timestamps, and privileged admin collections. A Firebase ID token by itself does not reproduce Admin SDK privileges; using the Firestore REST API under end-user rules would materially change the authorization model and transaction behavior unless each operation is deliberately redesigned and tested.

The next safe engineering increment is therefore an isolated HTTP adapter prototype that shares extracted domain/service functions with the existing callable wrappers, while preserving the callable path as rollback. Before selecting Render identity or changing frontend routing, prove one end-to-end Staging operation with verified Firebase ID token handling, equivalent authorization, transactional idempotency, and emulator/integration coverage. Keep privileged admin operations out of the prototype until the identity and audit model is proven.


## CI and Android Staging artifact verification — 2026-12-29
- Rides CI run `52620237552` completed successfully, including Firestore rules and callable integration tests, frontend/admin syntax checks, Firebase project binding, and configuration validation.
- Staging Android build run `52620237497` completed successfully and uploaded artifact `rides-almagd-android-staging-debug-parallel`.
- Artifact ID: `18185643213`; SHA-256: `ac262c6b290e9d9e45734f481a72c55c934ff986f938456331ee0e285114b906`.
- The artifact is available from the GitHub Actions run page until its listed expiry; it is a Staging debug build, not a Production release.
- Production Config QA and R90 preflight also completed successfully.
- The separate Staging backend deployment run still fails at the first Gen 2 function deployment with the previously recorded project billing/access 403. Successful CI and APK creation do not remove that deployment blocker.


## Verified operation inventory and free-host selection — 2026-12-29

### Operation count correction
The current source exports **17 callable handlers**, not 16. The additional counted handler is `adminConfirmWalletTopUp`; it is callable/exported but intentionally always rejects with `failed-precondition` and creates no wallet balance or ledger entry. Keep it in the compatibility/test inventory as disabled, not as an active funding feature.

### Sensitivity classification
| Operation | Sensitivity | Required server-side gate |
|---|---|---|
| createTrip | High | Authenticated customer role, not blocked; validate coordinates and requestId; preserve dispatch selection and transaction |
| acceptTrip | High | Authenticated invited captain, verified/online/not blocked; atomic single-winner assignment |
| advanceTrip | High | Authenticated trip party; captain-only non-cancel transitions; legal state machine; requestId idempotency |
| updateCaptainLocation | Very high | Assigned captain only; active trip state |
| requestCaptainAccess | Medium | Authenticated account; prevent customer-to-captain role escalation |
| updateCustomerLocation | Very high | Trip owner only; active trip state |
| setCaptainAvailability | High | Verified, non-blocked captain; update captain and presence consistently |
| updateCaptainPresence | Very high | Verified, online, non-blocked captain; own GPS only |
| offerPrice | High | Verified online invited captain; one offer per captain/trip; preserve requestId behavior |
| respondToOffer | High | Trip customer only; pending offer; atomic acceptance/rejection and competing-offer updates |
| saveContactPhone | High | Authenticated account owner; update only own customer/captain record |
| getTripContacts | Very high | Accepted trip party only; disclose only the two trip parties' contact details |
| adminOverview | Critical | Admin UID record, enabled admin role, and authenticated token email match |
| adminSetCaptainStatus | Critical | Same admin gate; transactional status/presence/audit updates |
| adminSetAccountBlocked | Critical | Same admin gate; account type validation; preserve audit and presence behavior |
| adminSetCommission | Critical | Same admin gate; validate 0–50; current source writes settings and audit separately (not one transaction) |
| adminConfirmWalletTopUp | Critical / disabled | Preserve unconditional failed-precondition; no balance or ledger writes |

### Existing behavior and test coverage notes
- The source currently uses Firebase Functions v2 `onCall`; callable auth context supplies the authenticated UID. The HTTP adapter must instead extract a Bearer token and verify it with Firebase Admin Auth before calling shared operation logic. Client-supplied UID, role, email, or admin flags are never identity evidence.
- Authorization is currently derived from Firestore records (`users`, `captains`, `adminUsers`) plus token email for admin matching. Preserve these checks in shared services; do not move trust to request JSON.
- Transactional behavior is operation-specific, not universal. For example, trip creation, acceptance, lifecycle transitions, GPS authorization/write, offers, and account status changes use transactions; `getTripContacts` is read-only; `adminSetCommission` currently performs separate settings and audit writes. Do not falsely describe every handler as transactional or silently change semantics during extraction.
- Existing emulator integration tests exercise the full callable journey, dispatch limits, offers, admin controls, and disabled wallet funding. Additional REST-specific tests are still required for missing/invalid/expired/revoked tokens, spoofed UID/role/admin fields, every handler's authorization boundary, request replay, conflicting request IDs, concurrent accept/offer response, and HTTP error mapping.
- Existing integration coverage is not yet proof of REST parity. The HTTP adapter must run the same shared operation functions and pass both existing callable tests and a REST test matrix against the Staging Firebase Emulator Suite.

### Free-host decision for the first Staging latency trial
- **Preferred candidate: Render Free Web Service**, not yet created. It runs a conventional Node.js HTTP process compatible with the existing Node 22 / Firebase Admin SDK design and supports server-side environment secrets.
- Current published free limits include 750 instance-hours per workspace/month; services spin down after 15 minutes idle and typically need about a minute to wake. Free services may restart, so the API must be stateless between requests and rely on Firestore for durable state.
- Do not use an external ping/keep-alive to disguise cold starts. Measure true warm latency and first-request latency after 15, 30, and 60 minutes idle from Egypt. Record p50/p95, timeout/error rate, and authentication overhead. If post-idle latency fails the agreed test threshold, reject the free host rather than connect the app.
- Render is only the first candidate because it matches the current Node/Admin SDK runtime and has an available connected workspace integration. It is not approved as production hosting and no service has been created.
- The only credential model considered for this candidate is a Staging-only service account secret injected through the host's private environment settings, never committed to Git or exposed to clients/logs. Its IAM roles must be least-privilege and limited to the Staging project. No key has been generated or stored.
- No frontend endpoint switch is allowed until all 17 exports (including the disabled wallet handler) have an explicit REST mapping and tests, and the latency/security gates pass.

### Current next implementation increment
Extract the existing operation bodies into shared service functions with a small callable adapter and a separate HTTP adapter. Keep the current callable exports as the rollback path, but disable their deployment workflow for this branch by path/dispatch policy until explicitly authorized; do not trigger Firebase Functions deployment as a side effect of documentation or REST-only work. Add the REST adapter first for health/auth plumbing and a non-mutating authenticated identity probe; then migrate operation wrappers incrementally with emulator tests. No Render service and no frontend switch until the adapter is complete and proven.
