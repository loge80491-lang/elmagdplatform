# Pre-implementation security audit — captain trip data exposure

Audit date: 2026-12-28
Branch reviewed: `experiment/firestore-direct-backend`
Status: findings documented; no runtime fix applied in this audit.
Scope: captain pre-selection trip visibility only.

## Executive finding

The current experiment has two distinct exposure concerns that must be resolved before a captain inbox can be considered secure:

1. The captain UI renders both pickup and destination map links before the customer chooses an offer.
2. Firestore's current trip document read rule allows an eligible nearby captain to read the full trip document. Hiding destination in the UI would not prevent a modified client from reading the destination field if the full document read is authorized.

These are findings in the current experimental branch. They do not mean the unsafe broad collection query succeeds: the current rules intentionally deny the captain's broad nearby-trip list query in emulator tests.

## Evidence inspected

### Frontend

File: `rides-frontend/app.js`

In `subscribeCaptainTrips()`:
- The client builds requested-trip collection queries over pickup coordinate bands.
- It merges returned documents and applies a client-side Haversine <= 15 km filter.
- It renders a pickup map link and a destination map link in the captain trip card before offer selection.
- It submits a price offer through `offerPriceDirect`.

Relevant source line in the inspected branch: the trip card template includes both `mapLink(t.pickup)` and `mapLink(t.destination)`.

### Firestore rules

File: `rides-backend/firestore.rules`

The trip match currently allows reads when:
- the caller is admin; or
- the caller is a trip member; or
- `validNearbyTrip(resource.data)` returns true.

The nearby check validates captain status/location and a conservative coordinate bound. When a direct read is authorized, the read returns the complete trip document, not a field-filtered projection.

### Emulator tests

File: `rides-backend/functions/test/firestore-rules.test.cjs`

Existing tests cover:
- direct get for a trip inside the conservative bound;
- direct get denial for an out-of-bound trip;
- denial for a pending captain;
- denial of the collection query, even when constrained to a small pickup rectangle.

The current tests do not establish that destination/contact fields are withheld from an eligible captain before customer selection.

## Severity and required disposition

### Finding A — destination shown before selection

Severity: High for the stated privacy requirement.

Required correction:
- The pre-selection captain card must not render destination, destination coordinates, destination address, customer phone, or private customer notes.
- Do not rely on CSS, hidden DOM, or UI-only omission.
- The customer-selected captain may receive the minimum additional trip/contact details required for the accepted ride, after the selection transaction succeeds and authorization is rechecked.

### Finding B — full trip document readable by eligible captain

Severity: Critical relative to the stated data-minimization contract.

Required correction:
- Do not authorize a non-member captain to read the full `trips/{tripId}` document.
- Do not attempt to solve this with frontend field omission.
- Introduce a separate minimal pre-selection dispatch payload/document that contains only allowed fields (trip ID, pickup point or deliberately coarsened pickup, vehicle category if needed, creation/expiry metadata).
- Ensure that only a trusted dispatcher can create or update active eligibility records.
- Keep destination and customer contact data in a separately protected record or in the authoritative trip document with rules that do not grant pre-selection captain access.
- Revalidate eligibility on every sensitive read and offer submission.
- After customer selection, authorize the selected captain through the trip's authoritative assignment state; other captains must remain denied.

## Required test additions

1. An eligible nearby captain can read only the minimal pre-selection dispatch payload.
2. An eligible nearby captain cannot read the authoritative full trip document before selection.
3. Direct document-ID guessing cannot retrieve destination/contact data.
4. Destination/contact fields are absent from every pre-selection response, not merely hidden by the UI.
5. The selected captain can access only the post-selection fields allowed by product policy.
6. A losing captain cannot access post-selection details.
7. Revoked/expired inbox entries cannot be used to read a payload.
8. Broad trip queries remain denied.
9. Customer and admin access to their permitted trip details remains intact.
10. Concurrent offer selection still yields exactly one winner.

## Safe implementation order

1. Add emulator tests for the full-document exposure before changing rules.
2. Design the minimal dispatch payload and its ownership/write authority.
3. Implement trusted dispatcher and rules only after provider/cost approval.
4. Change captain UI to render only the minimal payload.
5. Run emulator, integration, and two-device tests.
6. Keep feature flag disabled until explicit release approval.

## Non-changes

- No Firestore rules or frontend runtime code were modified by this audit.
- No production Firebase deployment.
- No billing upgrade or paid service.
- No PR merge or readiness transition.
- No WordPress `/rides/` or MEP changes.
- Customer offer-based selection remains unchanged; no automatic assignment.
