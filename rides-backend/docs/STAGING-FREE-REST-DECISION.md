# Free Staging REST migration — implementation gate

Date: 2026-12-29
Repository: loge80491-lang/elmagdplatform
Work branch: experiment/rides-staging-rest-api
Target Firebase project: elmagd-rides-staging
Production project: elmagd-dddd4 (must remain untouched)

## Decision

Use a free-tier external HTTP service for Staging only. Do not deploy Firebase Cloud Functions, enable billing, create paid resources, change Production, or change the shipping project.

## Findings verified from repository source

1. The current backend entry point `rides-backend/functions/src/index.ts` exports Firebase Functions v2 `onCall` handlers. It is not an Express application.
2. The functions package currently depends on `firebase-admin` and `firebase-functions`; it does not declare Express or an HTTP API server.
3. The frontend currently initializes Firebase Auth and Firestore, and its callable adapter uses `httpsCallable` on the default-branch implementation. A migration therefore needs a coordinated Staging-only client adapter; changing only the server URL is insufficient.
4. The existing `staging-dispatch-worker.mjs` is a short-lived/local dispatcher process. It is not an HTTP API and does not implement the full callable operation set.
5. Existing staging helpers contain a different historical project ID (`elmaged-staging-30153`) and/or a staging-prefix allowlist. The requested canonical target is `elmagd-rides-staging`. Do not silently treat these as interchangeable; the staging Web App config and all project guards must be reconciled before any connection is attempted.
6. Render currently has no services in the connected workspace. No service has been created.

## Required architecture

- Keep Firebase Authentication and Firestore as the identity and data systems.
- REST requests must carry a Firebase ID token in the Authorization Bearer header.
- Verify every token with Firebase Admin SDK `verifyIdToken`; derive the actor UID exclusively from the verified token. Never accept a client-supplied UID as identity.
- Use a dedicated Staging-only service identity. Store its credential only as a secret environment variable on the Staging service; never commit it, print it, or bundle it in the app.
- Keep server-side role, blocked-account, captain verification, ownership, and admin checks equivalent to the current callable implementation.
- Preserve the current Firestore transaction boundaries and idempotency keys. Repeated requests must return the original result or a deterministic conflict, never create duplicate trips/offers/events.
- Keep existing Firestore listeners for realtime reads where safe; route privileged writes through the API.
- Use explicit request schemas, bounded payloads, CORS allowlisting for the Staging origin, rate limiting, structured error mapping, and health/readiness endpoints that reveal no secrets.

## Migration sequence

1. Inventory every exported callable and every frontend call site. Produce a one-to-one operation matrix before implementing endpoints.
2. Extract each callable's business operation into shared functions used by both the existing callable wrapper and the new REST adapter. Do not fork or reimplement a second business-logic copy.
3. Add REST routes as thin adapters that verify Firebase ID tokens and invoke the shared operations.
4. Add unit and integration tests for unauthenticated requests, forged UID attempts, customer/captain/admin role boundaries, blocked accounts, ownership, concurrent acceptance/offer selection, retries, idempotency, and transaction conflicts.
5. Add a Staging-only frontend transport adapter. Production must continue using its existing transport and config without modification.
6. Run the full test suite against Firebase Emulator Suite and a disposable Staging test dataset.
7. Only after all gates pass, create one free Render web service connected to this branch. No paid plan, database, cache, or add-on.
8. Verify cold-start latency, warm latency, auth verification, Firestore reads/writes, and all operation contracts. A free service may sleep; record the first-request delay and do not claim production-grade availability.

## Hard blockers before deployment

- Confirm the actual Firebase Web App configuration for project `elmagd-rides-staging`; repository copies contain placeholders and historical project IDs.
- Provision a least-privilege service identity for this Staging project and a secure credential delivery path to Render. GitHub Actions WIF is not automatically available to Render. No credential exists in this repository and none may be invented.
- Complete the callable inventory and shared-logic extraction. The current local dispatcher is not a substitute for the 16 backend operations.
- Verify that the Render workspace's free web-service option is available at plan time. Do not approve any paid resource or billing change.

## Safety constraints

- No writes to `elmagd-dddd4` (Production).
- No writes to the shipping project.
- No Firebase Functions deployment.
- No billing activation.
- No service creation until the code, test, project-ID, and secret-delivery gates above are satisfied.
- Do not merge this branch automatically.
