# No-Blaze Firestore-direct experiment

Branch: `experiment/firestore-direct-backend`  
Base: `main` at `b9fe735ae9777837566fa3439640a87f94016ecc`

## Scope and safety
This is an isolated experiment. It does not deploy Firestore rules, Cloud Functions, GitHub Pages, Hostinger files, or WordPress changes. It does not modify `/rides/` or any MEP assets. Firebase Blaze remains disabled.

## Implemented in this phase
- Captain availability now writes directly to the captain's own Firestore document.
- Firestore rules permit only an authenticated, verified, unblocked captain to change only `availability` and `updatedAt`; allowed values are `online` and `offline`.
- Existing direct Firestore flows remain: customer trip creation, captain acceptance, captain price offers, customer offer response, and admin dashboard reads/admin writes (as already implemented in the frontend).

## Explicitly not migrated / disabled pending a safe design
- `advanceTrip`: arrived / started / finished / cancelled. Do not loosen trip writes until a rules-only atomic state machine and emulator tests cover actor, prior state, event ID, timestamps, and cancellation.
- `updateCaptainLocation`, `updateCustomerLocation`: live GPS. Remain unavailable; rules must bind updates to the assigned participant and active trip, with privacy and cleanup behavior.
- `getTripContacts`: cross-account phone disclosure. Remains unavailable; do not broaden profile reads.
- `requestCaptainAccess`: no self-created captain profile is introduced in this phase; admin provisioning/approval remains controlled.
- `adminConfirmWalletTopUp`: intentionally disabled. No wallet writes or real-money flows.
- Server-side fare calculation remains unavailable. Any customer/captain agreed offer remains an offer record, not a server-verified payment or settlement.

## Required emulator checks before considering merge
1. Verified unblocked captain can toggle own availability; unverified, blocked, customer, and other-user writes are denied.
2. Captain cannot modify display name, verification status, phone, or any unrelated field through availability update.
3. Existing create-trip, accept-trip, offer-create, offer-accept/reject, admin and wallet-denial tests still pass.
4. Concurrency: exactly one captain can accept a requested trip.
5. No production deployment until the emulator suite passes and a separate review approves the rules.

## Operational conclusion
This branch is a limited no-Blaze pilot, not a complete live dispatch backend. Trip lifecycle, GPS, protected contact exchange, trusted fare calculation, notifications, and automated cleanup still require either carefully tested rules-only flows or a non-Cloud-Functions server host. Do not represent the service as ready for real rides.
