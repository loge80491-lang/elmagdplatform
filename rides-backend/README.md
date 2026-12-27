# Elmagd Rides — Firebase backend foundation

This isolated folder adds a Firebase backend foundation for the Elmagd Rides app. It does not alter WordPress, MEP, or the existing platform runtime.

## Scope
- Firebase Authentication Email/Password is the intended identity provider; enable it in the Firebase project.
- Firestore stores trips and append-only trip events.
- Cloud Functions enforce trip state transitions and atomic captain acceptance.
- Realtime Database stores the latest captain and customer GPS points under a trip-scoped record. Clients call `updateCaptainLocation` / `updateCustomerLocation`; direct RTDB client writes are denied.
- `requestCaptainAccess` creates a pending captain profile. Only a trusted administrator can set `verificationStatus=verified`; verified captains can toggle their own availability with `setCaptainAvailability`.
- Location is removed when a trip is finished or cancelled.

## Trip state machine
`requested → accepted → arrived → started → finished`; `cancelled` is allowed only before `started`.

All state-changing operations are callable functions. Clients cannot directly create or mutate trip documents. Acceptance uses a Firestore transaction, so only one captain can win.

## Deploy
Requires Node.js 20, Firebase CLI, an authenticated Firebase project with ID `elmagd-rides`, and Realtime Database enabled for that project.
1. Copy `.firebaserc.example` to `.firebaserc` and confirm the project ID.
2. Enable Email/Password in Firebase Authentication.
3. Create/enable the Realtime Database instance in the Firebase console and ensure the Admin SDK runtime has its database URL configured.
4. Run `cd rides-backend/functions && npm install && npm test` (TypeScript build plus trip-state unit tests).
5. From `rides-backend`, run `firebase emulators:start` for local testing.
6. Deploy only after review: `firebase deploy --only firestore:rules,database,functions`.

No Firebase credentials or service-account keys belong in Git. This PR does not create or deploy the cloud project. Fare configuration is explicitly development-only until the business tariff and road-routing provider are approved.

## Location privacy
Only the captain assigned to a trip can publish its location through the callable function. The RTDB rules deny direct client reads and writes; clients can subscribe to the trip-scoped RTDB record only after the server seeds participant IDs. Both customer and assigned captain are authorized readers; direct writes remain denied. Do not expose other trips' location records.
