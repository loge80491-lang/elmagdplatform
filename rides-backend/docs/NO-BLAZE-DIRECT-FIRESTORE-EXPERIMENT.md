# No-Blaze Firestore-direct experiment

Branch: `experiment/firestore-direct-backend`  
Base: `main` at `b9fe735ae9777837566fa3439640a87f94016ecc`

## Implemented
- Captain availability is updated directly in Firestore. Only a verified, unblocked captain may change their own `availability` and `updatedAt`, with values `online|offline`.
- Captain access request/registration is direct: the authenticated user may create only their own captain profile with fixed `role=captain`, `verificationStatus=pending`, and `availability=offline`. An existing customer profile cannot be converted. Admin approval remains the only way to verify/enable a captain.
- Existing direct Firestore flows remain for customer trip creation, captain acceptance, captain price offers, customer offer response, and admin dashboard reads/admin writes.

## Not migrated / remains unavailable
- `advanceTrip`: arrived / started / finished / cancelled; requires a separately tested atomic state machine and event audit. Fare finalization cannot be trusted to client code.
- Live GPS uses `tripLocations/{tripId}/positions/{uid}` directly. Each participant opts in and grants browser permission. The latest point includes `expiresAt`, set to approximately 24 hours after the write; Firestore TTL can remove expired documents after the configured TTL policy is enabled. Rules require an expiry timestamp later than the server request time, and restrict reads to trip participants while active. The client proposes a 24-hour retention window; TTL policy is the actual cleanup mechanism.
- `getTripContacts`: cross-account phone disclosure remains disabled; internal trip chat remains available. The UI now explains this instead of making a failing callable request.
- Lifecycle buttons use atomic Firestore transactions with matching immutable state events. GPS updates are opt-in and participant-scoped. Each update refreshes a 24-hour expiry timestamp; TTL deletion is asynchronous and must be enabled for the `expiresAt` field in Firestore. Cross-account phone disclosure remains held back.
- `adminConfirmWalletTopUp`: intentionally disabled; no wallet writes or real-money flows.
- Server-side fare calculation, push notifications, scheduled cleanup and dispatch automation remain unavailable on Spark-only direct Firestore.

## Required emulator checks before merge
1. Only a user can create their own captain profile; cannot create one if a customer profile exists.
2. Created captain profile must be pending/offline with exact allowed fields; cannot self-verify or start online.
3. Verified unblocked captain can toggle own availability; unverified, blocked, customer and other-user writes are denied.
4. Captain cannot alter display name, verification status, phone or unrelated fields through availability update.
5. Lifecycle transitions are performed in a Firestore transaction with a paired immutable event: customer cancellation from requested/accepted/arrived; assigned verified captain accepted→arrived→started→finished.
6. Rules bind actor, previous state, next state, event timestamp, and allowed changed fields; the agreed captain offer fare is not editable during lifecycle transitions.
7. Direct unpaired state writes, forged events, out-of-sequence transitions, stranger transitions, and fare changes are denied by Emulator tests.
8. Existing create-trip, accept-trip, offer-create, offer-accept/reject, admin and wallet-denial tests still pass.
9. Concurrent captain acceptance must result in exactly one accepted captain.
10. Live GPS writes are allowed only for the signed-in trip participant's own position document and only while the trip is active; strangers, spoofed IDs, invalid coordinates, missing expiry and an expiry timestamp in the past are denied.

## Enable GPS document cleanup (pending project configuration)

After reviewing the Firebase project and confirming permission, enable the TTL policy for the `positions` collection group using Cloud Shell:

```bash
gcloud firestore fields ttls update expiresAt --collection-group=positions --enable-ttl --project=elmagd-dddd4
gcloud firestore fields ttls list --collection-group=positions --project=elmagd-dddd4
```

The TTL field is `expiresAt`; each new GPS update sets it approximately 24 hours ahead. TTL deletion is asynchronous and documents are typically deleted within 24 hours after expiration. TTL deletes count toward Firestore document-delete costs. Do not treat expiry as immediate access revocation; Firestore rules already deny reads when the trip is terminal. Existing GPS documents without `expiresAt` will not be deleted by this policy unless backfilled or manually cleaned.

## GPS privacy note
The browser requests location permission only after the participant presses the explicit sharing button. Location records are stored as the latest position per participant, not a continuous route history. Every GPS update refreshes `expiresAt` to 24 hours ahead. Configure Firestore TTL on the `expiresAt` field in the `tripLocations/{tripId}/positions` collection group before enabling production use. TTL deletion is asynchronous and may take additional time after expiry; Firestore rules independently deny access as soon as the trip becomes terminal. Existing position documents written before this change do not have `expiresAt` and require a one-time cleanup or backfill.

## Nearby trip read boundary (experimental, emulator verification pending)
- New customer trip documents store top-level `pickupLat` and `pickupLng`, and Firestore rules require them to equal the nested pickup coordinates.
- A non-member captain can read an open requested trip only when the captain is verified, online, unblocked, has their own `captainLocations/{uid}` record updated within two minutes, and the pickup passes a conservative coordinate-distance bound.
- The rule uses a deliberately conservative local coordinate upper bound (112 km per degree on both axes) with squared distance threshold `0.01794`. It can omit some trips near the 15 km edge; it is intended not to widen the permitted radius.
- The frontend queries 16 bounded coordinate strips and then applies the exact Haversine 15 km display filter. This creates multiple live listeners and requires the composite index on `state, pickupLat, pickupLng`; read volume and query performance still need measurement.
- Location is supplied by the captain's browser/device. Firestore rules cannot prove that GPS coordinates are genuine, so this is not anti-spoof protection or a trusted-location attestation.
- This implementation is experimental until the Firestore Emulator tests pass on the latest commit and the two-device test is completed. Do not deploy the rules or frontend yet.

## Scope and safety
This is a limited pilot, not a complete live dispatch backend. It is isolated on this branch and is not deployed. No Firebase rules or Cloud Functions are deployed; no GitHub Pages or Hostinger deployment; no WordPress `/rides/` or MEP changes; Blaze remains disabled. Do not represent this as ready for real rides.
