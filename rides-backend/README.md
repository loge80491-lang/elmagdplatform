# Elmagd Rides — Firebase backend

Backend for the Elmagd Rides web client. Production Firebase project: `elmagd-dddd4`; isolated test project: `elmaged-staging-30153`.

## Services
- Firebase Authentication Email/Password for customer and captain sign-in.
- Firestore stores customer/captain profiles, trips, append-only trip events, offers, and live trip locations.
- The current web client performs selected trip operations directly through Firestore: trip request creation, captain offers, customer offer decisions, captain availability, and participant GPS updates. These writes are constrained by Firestore Security Rules and covered by Emulator tests.
- Callable Cloud Functions remain in use for trip lifecycle advancement, authorized contact disclosure, and administrative operations. Legacy callable exports remain in the backend; do not remove them until every client and integration reference has been checked.
- Live GPS is stored in `tripLocations/{tripId}`. Reads are restricted to active trip participants; updates are limited by rules to the assigned captain or customer, for active trips, with validated coordinates and account eligibility.
- Captain self-registration creates a `pending` profile. A trusted administrator must approve the captain; the client cannot self-verify.
- Admin access requires an enabled `adminUsers/{uid}` record with role `admin` and an email matching the verified Firebase Auth token.

## Trip lifecycle
`requested → accepted → arrived → started → finished`; cancellation is allowed only before `started`. A customer's accepted captain offer is retained as the agreed fare; the fallback fare remains a development estimate.

## Local verification
Requires Node.js 20, Java 21, and Firebase CLI.
1. Copy `.firebaserc.example` to `.firebaserc` only for local development; verify the selected project before any deploy command.
2. Enable Email/Password in the Firebase Authentication emulator or intended test project.
3. Run `cd rides-backend/functions && npm install`.
4. Run `cd rides-backend && firebase emulators:exec --project demo-elmagd-rides --only auth,firestore,functions "cd functions && npm run test:emulator"`.
5. Run the web client through HTTPS or localhost with an explicitly selected Firebase configuration.

## Deployment and release gate
CI/Emulator success and a staging APK build do not mean Firebase rules or Cloud Functions have been deployed. Deploy to the isolated staging project only after staging credentials and target project are explicitly verified. Never deploy this branch to production as part of routine testing.

Do not accept real rides until the complete connected trip lifecycle has passed on staging, captain approval is configured through a trusted admin process, the routing provider and commercial tariff are approved, and privacy, retention, and monitoring have been reviewed.

The fare fallback is a development estimate (`DEV_ONLY`), based on straight-line distance and elapsed time. It is not a commercial quote. There is no active wallet settlement or real-money top-up in this release. No service-account key or Admin credential belongs in the web client or Git.
