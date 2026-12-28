# Elmagd Rides — Firebase backend

Backend for the Elmagd Rides web client. Firebase project: `elmagd-dddd4`.

## Firebase project aliases
- `production`: `elmagd-dddd4`
- `staging`: `elmaged-staging-30153`
- Deploy the static web preview with `firebase deploy --only hosting --project staging` from this directory. The explicit project is required; do not omit `--project`.
- The frontend selects Staging with `?firebaseEnv=staging`; Firebase Hosting on Spark supports this static preview.
- Firestore rules and indexes are configured here, but deploy them separately and only to Staging with `firebase deploy --only firestore:rules,firestore:indexes --project staging`.
- Cloud Functions require the Blaze plan and are not deployable while the project remains on Spark. Do not upgrade billing without explicit approval.

## Services
- Firebase Authentication Email/Password for customer and captain sign-in.
- Firestore for customer/captain profiles, trips, append-only trip events, and live trip locations.
- Callable Cloud Functions enforce all state changes, server-side fare calculation, location ownership, and atomic captain acceptance.
- Live GPS is stored in `tripLocations/{tripId}`. Only the customer and assigned captain may read it; clients cannot write location documents.
- Captain self-registration creates a `pending` profile. A trusted administrator must approve the captain; the client cannot self-verify.

## Trip lifecycle
`requested → accepted → arrived → started → finished`; cancellation is allowed only before `started`.

## Local verification
Requires Node.js 20, Java 21, and Firebase CLI.
1. Copy `.firebaserc.example` to `.firebaserc`; it selects `elmagd-dddd4`.
2. Enable Email/Password in Firebase Authentication and create the Firestore database in the Firebase console.
3. Run `cd rides-backend/functions && npm install`.
4. Run `cd rides-backend && firebase emulators:exec --project demo-elmagd-rides --only firestore "cd functions && npm test"`.
5. Run the web client through HTTPS or localhost.

## Deployment gate
Do not deploy or accept real rides until CI passes, callable integration/concurrency tests are completed, captain approval is configured through a trusted admin process, the routing provider and commercial tariff are approved, and privacy/retention/monitoring have been reviewed.

The fare currently returned by the backend is a development estimate (`DEV_ONLY`), based on straight-line distance and elapsed time. It is not a commercial quote. No service-account key or Admin credential belongs in the web client or Git.
