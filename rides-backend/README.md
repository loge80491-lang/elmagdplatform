# Elmagd Rides — Firebase backend

Backend for the Elmagd Rides web client.

## Isolated Spark Staging preview

- Production remains the default project alias: `elmagd-dddd4`.
- The separate Staging alias is `elmaged-staging-30153`.
- Static Hosting serves only the frontend from `../rides-frontend`.
- Select the Staging Web App explicitly with `?firebaseEnv=staging` (the legacy `?firebase=staging` parameter remains supported).
- To publish **static Hosting only**, run from this directory: `firebase deploy --only hosting --project staging`.
- Do not deploy Firestore rules/indexes or Functions as part of the Hosting preview. Review and deploy those separately only after explicit approval.
- Cloud Functions require Blaze and are not available on Spark. The no-Blaze two-device test uses the short-lived local Admin SDK dispatcher documented in `docs/STAGING-LOCAL-FUNCTIONS-RUNBOOK.md`; it is not a deployed function.
- Never omit the explicit `--project staging` selector. Never put Admin credentials in the frontend or repository.

## Emulator checks

Requires Node.js 20, Java 21, and Firebase CLI:
1. Run `cd functions && npm install`.
2. Run `cd ../ && firebase emulators:exec --project demo-elmagd-rides --only firestore "cd functions && npm test"`.
3. The emulator checks do not connect to the live Staging or production projects.
