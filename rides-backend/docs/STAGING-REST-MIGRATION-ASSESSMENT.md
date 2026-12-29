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
