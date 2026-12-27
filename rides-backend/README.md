# Elmagd Rides — Firebase backend foundation

This isolated folder adds a Firebase backend foundation for the Elmagd Rides app. It does not alter WordPress, MEP, or the existing platform runtime.

## Scope
- Email/password identity is provided by Firebase Authentication (enable the Email/Password provider in the Firebase project).
- Firestore stores trips and append-only trip events.
- Cloud Functions enforce trip state transitions and atomic captain acceptance.
- RTDB can be added for high-frequency captain GPS presence in the next integration step.

## Trip state machine
`requested → accepted → arrived → started → finished`; `cancelled` is allowed only before `started`.

All state-changing operations are callable functions. Clients cannot directly create or mutate trip documents. Acceptance uses a Firestore transaction, so only one captain can win.

## Deploy
Requires Node.js 20, Firebase CLI, and an authenticated Firebase project with ID `elmagd-rides`.
1. Copy `.firebaserc.example` to `.firebaserc` and confirm the project ID.
2. Enable Email/Password in Firebase Authentication.
3. Run `cd rides-backend/functions && npm install && npm run build`.
4. From `rides-backend`, run `firebase emulators:start` for local testing.
5. Deploy only after review: `firebase deploy --only firestore:rules,functions`.

No Firebase credentials or service-account keys belong in Git. This PR does not create or deploy the cloud project. Fare configuration is explicitly development-only until the business tariff is approved.
