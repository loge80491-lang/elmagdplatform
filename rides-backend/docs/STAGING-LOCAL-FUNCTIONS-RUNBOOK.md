# Two-device Staging — local dispatcher runbook

Status: **owner confirms the separate Spark project, Email/Password Authentication, and Cloud Firestore setup are complete. Both GitHub Actions workflows passed on the latest code revision: build/unit tests, Firestore Emulator rules/integration tests, frontend/admin syntax checks, exact production and Staging Web App project bindings, and Firebase configuration validation. The real Firebase Staging execution and two-device ride test remain outstanding.**

Branch: `experiment/firestore-direct-backend`  
Production project (blocked): `elmagd-dddd4`  
PR #10 remains Draft and must not be merged for this test.

## Agreed topology

- **Firebase Authentication:** the owner's separate Spark staging project.
- **Cloud Firestore:** the same separate Spark staging project, with staging-only test data and rules.
- **Dispatch runtime:** a short-lived Node.js process on the operator's computer. It uses the existing pure dispatch planner, zone resolver, eligibility checks, and minimal inbox payload contract. It runs only during the two-device test and exits on Ctrl+C.
- **Web client:** a generated local copy of `rides-frontend` with a newly registered staging Web App config. The generated copy lives under `rides-backend/.staging/` and is git-ignored. The app header displays `بيئة الاختبار: <project-id>` so both phones can verify which Firebase project they opened.
- **Production:** no deployment, no config changes, no data access, no Blaze, no billing.

### Important Firebase limitation

Firebase Spark supports Authentication and Firestore, but does **not** support deploying Cloud Functions. This repository contains callable functions and Firestore triggers under `rides-backend/functions/src/index.ts`; those deployed endpoints/triggers are not available on the Spark staging project. The current rides frontend does not call Firebase callable functions: its tested trip creation, offers, offer selection, and state transitions use direct Firestore transactions governed by Firestore rules. Dispatch is handled during this Spark test by the standalone local worker below. This validates the Spark/direct-Firestore test path, not deployment or runtime behavior of the Cloud Functions backend.

A Functions Emulator also cannot receive remote Firestore trigger events from the real Spark database: it receives events from the Firestore Emulator. Do not expect a local Functions Emulator to subscribe to remote Spark Firestore.

For this topology, the dispatch trigger is therefore replaced during the session by the standalone local worker at:

`rides-backend/functions/scripts/staging-dispatch-worker.mjs`

It polls only recent requested trips in the explicitly named staging project, reuses the production trigger's pure planner and zone logic, writes the same allowlisted per-captain inbox records, and removes inbox entries after assignment/closure/expiry. It does not deploy a Function, create a permanent service, or use the Firestore Emulator. The two-device Spark path uses the frontend's direct Firestore operations plus the local dispatch worker. Any feature switched back to a callable endpoint or deployed Firestore trigger will require a supported Functions project (Blaze) or a separately implemented local substitute; do not silently enable billing.

## Tooling added in this branch

- `npm run staging:client`: generates an isolated client copy from the existing frontend and writes the staging Web App config from environment variables. It rejects the known production project ID and a mismatched auth domain.
- `npm run dispatch:staging -- --project ID --confirm-staging ID`: builds the shared backend modules and starts the local dispatcher. It requires `STAGING_PROJECT_ID` to match both explicit command arguments and refuses the production project.
- `rides-backend/.gitignore`: excludes the generated staging client and local credentials.
- The original `rides-frontend/firebase-config.js`, `rides-backend/.firebaserc`, and production project settings are not edited.

## Owner-only Firebase Console setup

Use the already designated project `elmaged-staging-30153` only. Do not create another project and do not open or change `elmagd-dddd4`:

1. Confirm `elmaged-staging-30153` is still on **Spark**. The owner-provided Web App config is already present in `rides-frontend/firebase-config.staging.js`; do not register duplicate Web Apps unless the existing app is missing or invalid.
2. Confirm Email/Password is enabled and Cloud Firestore already exists. If either is already configured, leave it unchanged; do not create a second database.
3. Use only synthetic test accounts and data. Sign in/register one customer and one captain on the staging client. Do not use real customer information.
4. In Firestore Console, manually approve only the dedicated test captain profile:
   - Collection/document: `captains/{captainUid}`
   - `verificationStatus: "verified"`
   - `availability: "offline"`
   - `serviceZoneIds: ["test-zone"]`
   - Preserve the other profile fields created by registration.
5. Create or verify `serviceAreas/test-zone` with:
   - `active: true`
   - `center: { lat: <test latitude>, lng: <test longitude> }`
   - `radiusKm: <a suitable test radius>`
   - `adjacentZoneIds: []`
   Use a test area near the two-device test location. Do not use a real person's home address.
6. Do not enable Blaze, deploy Cloud Functions, enable billing, install extensions, or create scheduled services.

## Apply rules and indexes to staging only

From `rides-backend/`, after the project exists and the Firebase CLI is authenticated:

```bash
export STAGING_PROJECT_ID="elmaged-staging-30153"
export CONFIRM_STAGING_PROJECT_ID="$STAGING_PROJECT_ID"
firebase projects:list
node scripts/deploy-staging-firestore.mjs
```

The guarded helper allows the exact owner-supplied project ID `elmaged-staging-30153` (or the established staging namespace) and a second matching confirmation variable. It passes the project ID explicitly to Firebase CLI and deploys only Firestore rules and indexes; it does not deploy Functions, Hosting, or change `.firebaserc`. The helper refuses the production project and all project IDs outside the staging namespace.

## Prepare the local client

The tracked `rides-frontend/firebase-config.staging.js` already contains the Web App config supplied for `elmaged-staging-30153`. Keep that file as the source of truth; never copy production config into the generated client. From `rides-backend/functions/`, set the environment variables from that staging-only file (or from the same Web App entry in Firebase Console) without posting them in GitHub or chat:

```bash
export STAGING_PROJECT_ID="elmaged-staging-30153"
export STAGING_API_KEY="staging-web-api-key"
export STAGING_AUTH_DOMAIN="elmaged-staging-30153.firebaseapp.com"
export STAGING_APP_ID="1:...:web:..."
export STAGING_STORAGE_BUCKET="your-staging-storage-bucket"
export STAGING_MESSAGING_SENDER_ID="..."
npm run staging:client
```

Optional: set `STAGING_MEASUREMENT_ID` only if the staging Web App has one. The generated client is at `rides-backend/.staging/rides-frontend/`; it is a separate copy and does not overwrite the tracked frontend config.

## Authenticate the local worker

The local process needs a local Application Default Credentials identity with read/write access to the **staging** Firestore database. On the operator's computer:

```bash
gcloud auth application-default login
```

The signed-in Google identity must have a staging-only Firestore data role (for example, `roles/datastore.user`) on the staging project. Do not create or commit a service-account JSON key. Do not grant the worker access to production.

## Start the two-device session

Terminal 1 — serve the generated client:

```bash
cd rides-backend
python3 -m http.server 4173 --directory .staging/rides-frontend
```

For phone GPS, the browser needs a secure context. If the phones are not opening the page on localhost, expose this temporary local server through a short-lived HTTPS tunnel such as Cloudflare Quick Tunnel, then share its temporary HTTPS URL with the two test phones. Do not configure a permanent tunnel or deployment. Keep the tunnel open only for the test.

Terminal 2 — start the dispatcher:

```bash
cd rides-backend/functions
export STAGING_PROJECT_ID="elmaged-staging-30153"
npm install
npm run dispatch:staging -- --project "$STAGING_PROJECT_ID" --confirm-staging "$STAGING_PROJECT_ID"
```

The process logs only dispatch/revocation counts. It does not log phone numbers, destination coordinates, passwords, tokens, or precise GPS. It polls every two seconds and sends invitations to at most the nearest 20 eligible captains, within 15 km, using a fresh live GPS fix only (zone-center fallback is disabled for invitations) and a 60-second invite expiry. The worker revalidates exact 15 km distance, active zone, account status, trip state, GPS freshness, and the invitation's GPS snapshot every two seconds; it refreshes the snapshot only while still eligible, otherwise it removes the invitation.

Open the temporary HTTPS URL on both phones with the exact query parameter `?firebaseEnv=staging` (the app header must show `بيئة الاختبار: elmaged-staging-30153`):
- Phone A: sign in to the staging customer test account.
- Phone B: sign in to the separately approved staging captain account; allow location permission and set availability online.
- Phone A creates a synthetic trip with test pickup and destination points.
- Phone B should receive only its own minimal inbox item; it must not be able to read the authoritative trip document or see destination/customer contact details before selection.
- Phone B submits a price offer. Phone A sees the offer and explicitly chooses it. Confirm one winner only, the agreed price matches the chosen offer, losing offers close, and invitations are revoked.
- Continue the UI flow through arrival, start, and finish if those controls are available; confirm GPS sharing stops after the final state.

Stop the dispatcher with **Ctrl+C**, stop the temporary web server, and close the HTTPS tunnel immediately after the session.

## Acceptance and limitations

- The staging project must be visibly different from `elmagd-dddd4`.
- The captain must not be able to read the full pre-selection trip document; only the captain's own minimal inbox item is readable.
- The customer chooses the offer; there is no automatic first-captain assignment.
- At most 20 nearest eligible captains receive an invite; exact eligibility radius is 15 km; invite expiry is 60 seconds.
- Direct inbox gets and offer writes require the current fresh GPS timestamp to equal the invitation snapshot. The list query is owner-scoped for this Spark staging experiment; the local worker revokes stale/offline/blocked/out-of-zone items every two seconds. This list path is not a production trusted API.
- A local worker is an operator-run test process, not a permanent dispatch service. If the operator's computer sleeps, disconnects, or the process stops, dispatch pauses.
- No real ride, real payment, phone contact reveal, or production data is part of this test.
- This branch tooling has **not yet been executed against the owner's staging project**. Do not describe the two-device field test as passed until the owner completes it and returns the results.

## Cleanup

1. Stop the worker, local web server, and HTTPS tunnel.
2. Delete only the staging test accounts and test records if a reset is needed; verify the Firebase Console project ID before any deletion.
3. Revoke the local operator's staging Firestore role or remove the temporary local credential after testing.
4. Keep the staging Firebase project on Spark. Do not merge PR #10 or publish the app to production.


## Select the environment from the URL

The tracked frontend now defaults to production. To explicitly open the separate staging project, append:

```text
?firebaseEnv=staging
```

Example: `https://<temporary-test-host>/...?firebaseEnv=staging`

The exact value `firebaseEnv=staging` selects `firebase-config.staging.js`. The legacy alias `firebase=staging` remains supported only when `firebaseEnv` is absent; all other URLs use the existing production config. The header identifies the selected project. The staging PWA has a separate manifest whose `start_url` preserves the staging query parameter when installed. Do not share a staging URL as a production link.

The staging Web App API key is public client configuration, not a service-account credential. Never place Admin SDK credentials, private keys, or ADC files in the frontend or Git.


## Safe reset after a test

1. Stop the local dispatcher, HTTP server, and temporary HTTPS tunnel first.
2. Verify the Firebase Console project selector says exactly `elmaged-staging-30153` and remains on Spark.
3. Record the synthetic `tripId` and test `captainUid` values. Delete only that test trip's child documents (`trips/{tripId}/offers/*`, `trips/{tripId}/messages/*`, and `tripEvents/{tripId}/events/*`), its `tripLocations/{tripId}/positions/*` children, then the matching `tripLocations/{tripId}`, `dispatchWorkerState/{tripId}`, and `trips/{tripId}` documents. Remove only the matching `captainDispatchInbox/{captainUid}/items/{tripId}` item(s).
4. Do not delete Auth users, captain/customer profiles, service-area configuration, or any collection wholesale. If the trip ID or project is uncertain, do not delete anything.

## What to send back after the test

Send the outcome for each checkpoint: customer login, captain login/online, dispatch arrival, offer submission, customer selection, accepted state/agreed price, arrival/start/finish, GPS sharing stop, and offline/reconnect behavior. Screenshots should show the staging project banner and app state only; crop or cover email addresses, phone numbers, exact GPS coordinates, tokens, and other personal data. For errors, include the visible message and browser/phone model, but never passwords or authentication tokens.
