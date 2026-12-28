# Two-device Staging plan — Elmagd Rides

Status: **local staging tooling committed; waiting for the owner to create the separate Firebase Spark project and supply its Web App config locally. The real-device test has not run.**

Target branch: `experiment/firestore-direct-backend`  
PR: #10 — must remain open and Draft.  
Production project: `elmagd-dddd4` — blocked from all staging commands.

## Agreed architecture

1. Firebase Authentication remains on a new, separate Spark staging project.
2. Cloud Firestore remains on that same staging project.
3. The web/PWA is copied into an ignored local staging directory and uses only the new staging Web App config.
4. Dispatch runs as a short-lived local Node process. It uses the same pure planner, zone resolution, 15 km eligibility, fresh-GPS checks, nearest-20 global cap, 60-second invite TTL, and minimal per-captain inbox payload as the backend trigger.
5. No Cloud Function is deployed. No Blaze, billing, permanent worker, scheduler, Cloud Run service, or production access is required.
6. Two phones use the staging client over a temporary HTTPS URL so browser geolocation is available.

## Why the dispatcher is a local worker, not a Firestore trigger emulator

The Functions Emulator receives Firestore trigger events from the Firestore Emulator; it does not subscribe to document changes in a real remote Spark Firestore database. Since the agreed design keeps Auth and Firestore on the real staging Spark project, the local dispatch worker polls that staging Firestore and performs the trigger's dispatch work locally. This avoids silently moving the app's data to the Firestore Emulator.

## Implemented in this branch

- `rides-backend/functions/scripts/staging-dispatch-worker.mjs`: local-only worker; explicit project ID confirmation; rejects the known production project; reuses the existing pure dispatch planner/zone resolver; writes minimal inbox records; removes expired or unavailable invitations; handles Ctrl+C.
- `rides-backend/functions/scripts/prepare-staging-client.mjs`: creates a separate client copy with staging Web App settings supplied through local environment variables; refuses production ID and mismatched auth domain.
- `rides-backend/functions/package.json`: `staging:client`, `dispatch:staging`, and syntax-check commands; staging syntax checks are included in `npm test`.
- `rides-backend/.gitignore`: ignores generated staging client files and local credentials.
- Detailed manual procedure: `rides-backend/docs/STAGING-LOCAL-FUNCTIONS-RUNBOOK.md`.

The tracked production-bound `rides-backend/.firebaserc` and `rides-frontend/firebase-config.js` were not edited. The generated client replaces the Firebase config only inside the ignored staging copy.

## Owner actions still required

- Use the supplied Spark project `elmaged-staging-30153`, register its Web App, enable Email/Password, and create Firestore.
- Apply staging Firestore rules/indexes using the explicit `--project "$STAGING_PROJECT_ID"` command in the runbook.
- Create two test accounts, approve the test captain profile, and create one staging test service-area document.
- Authenticate the local worker with staging-only Application Default Credentials.
- Start the temporary HTTPS client URL and local dispatcher, then perform the two-device test.

## Safety and release gate

- Never use `elmagd-dddd4` for staging.
- Never run generic `firebase deploy`; the only Firebase deploy permitted for this test is the explicit staging-only Firestore rules/indexes command.
- Do not deploy Functions, enable Blaze, add billing, merge PR #10, publish to production, or alter WordPress `/rides/`.
- Do not touch MEP.
- The current staging tooling has not yet been executed against the owner's new Firebase project. Do not report the two-device field test as passed until the owner completes it and supplies results.
