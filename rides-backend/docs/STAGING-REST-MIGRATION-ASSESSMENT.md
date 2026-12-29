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
