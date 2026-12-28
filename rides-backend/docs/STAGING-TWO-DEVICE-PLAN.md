# Two-device Staging plan — Elmagd Rides

Status: **prepared plan; staging project and runtime are not yet provisioned**.
Target branch: `experiment/firestore-direct-backend`.
Production project: `elmagd-dddd4` — **do not use for this exercise**.

## Safety finding from the current branch

The current checked-in files are production-bound:
- `rides-backend/.firebaserc` sets the default project to `elmagd-dddd4`.
- `rides-frontend/firebase-config.js` points to `elmagd-dddd4`.
- `rides-frontend/firebase-config.example.js` also contains the production Web App values; it is **not** a staging template.
- The dispatch fan-out and inbox-revocation handlers in `rides-backend/functions/src/index.ts` are Cloud Functions triggers. Deploying those functions to a Firebase project requires the Blaze plan.

Do not run a generic `firebase deploy` from the current checkout. Do not copy either current frontend config file into a staging build. Do not deploy functions.

## Intended no-Blaze staging topology

1. A new Firebase project created manually in Firebase Console, on the no-cost Spark plan, with a unique staging-only project ID.
2. A separately built/copied web/PWA client whose Firebase Web App config contains only that staging project ID and its staging Web App values.
3. Staging-only Authentication users and Firestore data. No production user, trip, location, or document is copied.
4. Firestore rules and indexes applied explicitly to the staging project only.
5. A short-lived, operator-started dispatcher process on a trusted laptop, using the existing pure dispatch planner and Firebase Admin SDK against the staging Firestore. It runs only during the two-device session and is stopped at session end. It is not a deployed Cloud Function and creates no always-on service.
6. Two real phones open the staging client over HTTPS. One uses a customer test account and the other a captain test account.

**Implementation blocker:** the repository currently has Cloud Functions trigger handlers, but it does not yet contain a separately runnable staging dispatcher worker. The current client also depends on the per-captain inbox collection. Therefore a real-device staging session is **not ready** until the temporary worker is implemented, tested against the staging project, and given a safe start/stop procedure. Do not substitute an unrestricted client-side query of all open trips.

## Manual Firebase Console steps (owner action)

1. Open Firebase Console and create a **new project** dedicated to staging. Use a distinct ID such as `elmagd-rides-staging-<unique-suffix>`; do not reuse `elmagd-dddd4`. Keep the project on Spark. Skip Google Analytics unless it is specifically needed.
2. In Project settings, register a new Web App for the staging client. Copy its Web App config into a local, untracked staging config file. The `apiKey` in a Firebase Web config is not an Admin credential, but it must still identify the staging project.
3. In Authentication → Sign-in method, enable Email/Password for test accounts only.
4. Create the Firestore database in the staging project. Choose the database location carefully; the location is difficult or impossible to change after creation.
5. Add only test accounts. Provision the required test profile/administrator records in staging; never copy production account records.
6. Do not enable Blaze, Cloud Functions deployment, billing, extensions, scheduled jobs, or other paid services.

## Safe CLI actions after the owner creates the project

Run from `rides-backend/` only after setting `STAGING_PROJECT_ID` to the newly created staging project ID:

```bash
export STAGING_PROJECT_ID="your-new-staging-project-id"
test -n "$STAGING_PROJECT_ID"
test "$STAGING_PROJECT_ID" != "elmagd-dddd4"
firebase projects:list
firebase --project "$STAGING_PROJECT_ID" deploy --only firestore:rules,firestore:indexes
```

The explicit `--project` flag is mandatory. Review the displayed project ID before confirming. These commands apply only Firestore rules/indexes; they do not deploy Functions. If the staging project is not listed for the authenticated Firebase CLI account, stop and resolve access manually rather than changing the default project alias.

For local development, use a separate untracked `.firebaserc` in a dedicated staging worktree or a temporary checkout. Never commit a staging project ID into the production-bound `.firebaserc`, and never change the existing production-bound config as a shortcut.

## Required temporary dispatcher work (not yet implemented)

Before device testing, add a standalone operator-run worker that:
- Connects only to the staging project using Application Default Credentials or a least-privilege staging service identity; never commit credentials or service-account JSON.
- Refuses to start unless the configured project ID is explicitly the staging ID and is not `elmagd-dddd4`.
- Reuses `buildCaptainDispatchPlan`, the zone eligibility checks, 15 km exact radius, fresh-GPS rules, nearest-20 global cap, 60-second invite expiry, and minimal allowlisted inbox payload.
- Revalidates trip/captain/location snapshots before writing inbox items.
- Revokes inbox entries when a trip is assigned or closed.
- Logs counts and non-sensitive IDs only; never logs phone numbers, tokens, precise GPS, or destination data.
- Exposes an explicit start/stop command and exits cleanly. No daemon, scheduler, Cloud Run service, or persistent process.
- Includes integration tests for staging-project refusal, duplicate processing, expiry, reassignment/revocation, and nearest-20 selection.

The worker must be run by the operator only for the agreed test window, then stopped. Revoke its staging credentials when the test is over.

## Two-device acceptance checklist

- Both phones load the staging origin and the staging Firebase project ID is confirmed in the app's diagnostic panel/log.
- Customer and captain authenticate using staging-only test accounts.
- Captain is explicitly approved and online in staging, with a fresh GPS fix and selected service area.
- A customer trip produces an inbox item only for eligible captains within 15 km; at most the nearest 20 are invited globally.
- No captain sees destination or customer contact details before assignment.
- The first accepted/selected flow is exercised exactly as implemented in the current branch; competing invites close/revoke correctly.
- Test GPS loss/staleness, invite expiry, customer cancellation, captain going offline, and app background/foreground behavior.
- Stop the temporary dispatcher and verify it is no longer running. Confirm production project/config/data were not accessed or changed.

## Current completion state

- [x] CI on head `56f2e3e90b8fb57666db36c03d670797652313c1`: backend unit/emulator checks, frontend syntax/config checks, and release preflight all succeeded.
- [x] PR #10 remains open and Draft.
- [x] No production deploy, no PR merge, and no Blaze activation.
- [ ] Owner creates the independent Spark staging project and registers its Web App.
- [ ] Staging-only client configuration/build.
- [ ] Standalone temporary dispatcher implementation and tests.
- [ ] Apply staging Firestore rules/indexes with explicit project ID.
- [ ] Two-device field test.

**Go/no-go:** staging is not ready for the two-device test yet. The manual Firebase project creation and the temporary dispatcher are both outstanding.