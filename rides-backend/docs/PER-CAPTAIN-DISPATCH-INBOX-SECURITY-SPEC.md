> **Historical document — superseded.** This file records the original design proposal, not the current implementation state. The per-captain inbox and secure dispatch path have since been implemented on `experiment/firestore-direct-backend` and verified by emulator/CI. For current implementation, test evidence, TTL caveats, and release gates, see [`SECURE-DISPATCH-CUTOVER-STATUS.md`](./SECURE-DISPATCH-CUTOVER-STATUS.md). Keep this specification as historical design rationale; do not use its status line below as the current project status.

# Per-captain dispatch inbox — security and implementation contract

Status: design specification only; not implemented, not merged, and not deployed.
Branch: `experiment/firestore-direct-backend`
Project: `elmagd-dddd4`
Related: `GEOHASH-15KM-SPARK-FEASIBILITY.md`

## 1. Product behavior is fixed

A customer creates a ride request. Multiple eligible nearby captains may receive an invitation and submit their own prices. The customer compares offers and chooses one captain and one price. Only after customer confirmation is the ride assigned to that captain; all other offers close.

There is no automatic assignment and no captain-side direct acceptance. The dispatch inbox is discovery only; it must never reserve or assign a ride.

## 2. Security objective

A captain may learn that a ride exists only while all eligibility conditions are true:

- captain account is approved, enabled, not blocked, and online;
- captain location is recent (maximum age is a policy constant; current pilot rules use two minutes);
- the authoritative pickup point is within 15.0 km of the validated captain location;
- the trip is in the requested/open state and has no selected captain;
- the inbox entry is active and belongs to that captain.

Before customer selection, an eligible captain receives only the minimum data required to decide whether to submit an offer. Do not expose customer phone, destination, private notes, or unnecessary customer identity. A trip ID alone is preferred in the dispatch index; details should be fetched through a separately authorized, minimal response.

The exact distance check is Haversine over validated coordinates. Geohash/cell membership may find candidates but is never proof of eligibility.

## 3. Proposed data contract

### `captainDispatchInbox/{captainUid}/items/{tripId}`

Suggested fields:

- `tripId`: authoritative trip identifier.
- `status`: `active` | `revoked` | `expired`.
- `createdAt`: server timestamp.
- `expiresAt`: server timestamp / expiry deadline.
- `eligibilityVersion`: monotonically increasing generation or opaque version.
- `distanceBucket`: optional coarse display bucket only; never use as authorization.
- `dispatchReason`: internal enum such as `new_request` or `captain_moved`; do not expose private customer data.

Do not store customer phone, destination, full pickup address, or copied customer profile in inbox documents.

### Authoritative trip fields

The trip remains the source of truth for lifecycle and offers. Inbox entries must not independently set `captainId`, `agreedPrice`, `acceptedOfferId`, or trip state. The existing offer-selection transaction remains authoritative.

### Authoritative captain location

Use one current location record per captain, with server-validated field shape and timestamp. Treat browser GPS as untrusted input: range-check coordinates, rate-limit updates, reject impossible jumps where feasible, and never describe client GPS as cryptographically verified.

## 4. Trusted dispatcher responsibilities

A trusted server component is required to write inbox entries. It must:

1. Validate trip creation and pickup coordinate ranges.
2. Read current eligible captains and their fresh locations.
3. Calculate exact distance from each candidate captain to pickup.
4. Create an inbox entry only when distance is <= 15.0 km and all eligibility conditions pass.
5. Re-check captain status/location and trip state immediately before serving trip details or accepting an offer.
6. Revoke entries when captain goes offline, is suspended/blocked, location becomes stale, trip is cancelled/assigned/closed, or the trip moves outside the radius.
7. Recompute candidates after meaningful captain movement and after new trip creation.
8. Make dispatch processing idempotent; duplicate events must not create inconsistent entries.
9. Keep an auditable reason and timestamp for eligibility/revocation without retaining a detailed location trail.
10. Enforce rate limits and avoid unbounded fan-out.

A client must not be allowed to create an active inbox entry for itself or another captain. A client-written cell index or inbox is forgeable and does not satisfy this contract.

## 5. Read and offer authorization

- Captain reads only their own inbox path.
- An active inbox entry is not sufficient by itself to authorize sensitive trip fields.
- Server revalidates eligibility before returning the minimal trip payload.
- Offer submission revalidates captain approval, online status, current eligibility, trip open state, and offer constraints.
- Customer offer selection remains the only assignment path.
- The selection transaction must atomically claim the trip and close all competing pending offers.
- A stale inbox item must fail closed; it must not grant access after trip state or captain eligibility changes.

## 6. Revocation and race handling

Revocation is logical and immediate in authorization checks; TTL is only cleanup and never the security mechanism.

Race scenarios to cover:

- captain goes offline while a trip invitation is visible;
- captain location becomes stale while the inbox item remains;
- captain moves outside 15 km;
- customer cancels or another offer wins while a captain is submitting an offer;
- duplicate trip-created/location-updated events;
- two customers/clients attempt to process the same dispatch event;
- concurrent customer selection of two different offers.

All sensitive reads and offer writes must re-check current authoritative state. A cached active inbox entry cannot override a terminal trip state.

## 7. Threat model and mandatory negative tests

Test at least:

1. Captain A cannot read Captain B's inbox.
2. Unapproved, blocked, disabled, or offline captain cannot read active trip details or submit offers.
3. Stale/missing location fails closed.
4. Pickup just inside 15 km can be eligible; pickup just outside 15 km cannot.
5. Geohash cells intersecting the circle do not disclose outside-radius trip details.
6. Client cannot forge or modify active inbox entries.
7. Client cannot change `tripId`, eligibility version, status, or expiry to gain access.
8. Broad queries and direct document-ID guessing do not expose trip details.
9. Destination/contact fields remain unavailable before selection.
10. Revoked/expired inbox item cannot authorize a read or offer.
11. Moving across geohash boundaries does not cause false negatives for eligible rides or false-positive disclosure.
12. Duplicate dispatch processing is idempotent.
13. Concurrent offer selection yields exactly one winner and closes all other pending offers.
14. Trip cancellation/closure revokes access even before background cleanup.
15. Server errors, missing documents, and malformed coordinates fail closed.

Include test points around geohash edges/corners and multiple latitudes, including Egypt. Include a measured false-negative/false-positive report for candidate discovery, but do not confuse candidate metrics with access-control proof.

## 8. Deployment and cost gate

This design cannot be implemented securely by merely adding client-side Geohash queries to the current Spark-only app. It requires a trusted dispatcher (for example, a server-side service) with authenticated write authority.

Firebase Cloud Functions deployment requires Blaze. Do not enable Blaze, create paid resources, or provision a separate paid backend without explicit approval by the account owner / authorized adult. Until a trusted service is approved and deployed, the safe behavior is to keep broad nearby-trip list access denied.

No credentials or secrets belong in this document or in client code.

## 9. Acceptance gates before implementation is considered complete

- Data contract and threat model reviewed.
- Trusted dispatcher selected and cost approved by account owner.
- Rules deny all client writes to active inbox eligibility.
- Emulator tests cover all negative cases above.
- Integration tests cover dispatch, revocation, and race conditions.
- Two physical devices tested with location permissions and movement.
- Logs confirm no out-of-radius trip details are returned.
- Offer-based customer selection is preserved without automatic assignment.
- Explicit deployment approval obtained before production activation.

## 10. Current safeguards

- This file is a design specification only.
- No app code, Firestore rules, indexes, or deployed services are changed by this document.
- PR #10 remains Draft and unmerged.
- No Firebase Blaze upgrade, paid service, production deployment, real ride, or payment is authorized.
- WordPress `/rides/` and all MEP pages/files remain untouched.
