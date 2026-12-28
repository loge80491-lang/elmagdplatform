> **Historical audit — superseded by later implementation.** The findings below describe the pre-cutover client/rules state and are retained as an audit trail; they are not a statement of the current branch behavior. The per-captain inbox cutover has since been implemented on `experiment/firestore-direct-backend` and verified by emulator/CI. For current implementation, test evidence, TTL caveats, and release gates, see [`SECURE-DISPATCH-CUTOVER-STATUS.md`](./SECURE-DISPATCH-CUTOVER-STATUS.md). Do not use the historical findings below as the current runtime description.

# Secure dispatch client cutover audit

Status: source audit and implementation checklist; no runtime code or Firebase rules changed.
Branch: `experiment/firestore-direct-backend`
Audited source: `rides-frontend/app.js`, `rides-backend/firestore.rules`, dispatch contract and eligibility modules.

## Confirmed current client behavior

The current captain dispatch screen is not a minimal-inbox implementation:

1. `subscribeCaptainTrips()` creates 16 live queries against the top-level `trips` collection using pickup latitude/longitude ranges.
2. Each returned full trip document is placed in the client-side map and rendered with both pickup and destination map links.
3. The UI applies a client-side Haversine 15 km filter only after the full documents have arrived. This is presentation filtering, not authorization.
4. `offerPriceDirect()` reads the full trip and captain documents in a client transaction before writing an offer.
5. `hydrateUser()` starts this subscription for a verified captain whose availability is online and whose last known location is fresh.
6. `startCaptainLocationUpdates()` refreshes the captain's client-reported location every 60 seconds. The value is useful for candidate dispatch but is not proof against GPS spoofing.
7. Customer selection is implemented in `respondToOfferDirect()`: it reads offer candidates, then transactionally sets the selected captain and agreed price and closes pending competing offers. This customer-choice behavior must remain the sole assignment path.

## Confirmed security consequences

- The 16-query approach cannot establish per-captain dynamic-radius authorization in Firestore Rules; broad trip queries must remain denied.
- The current trip read rule includes `validNearbyTrip(resource.data)`. When it authorizes a captain, Firestore returns the complete trip document, including destination. The UI's filtering or hiding of a field cannot protect it.
- Current captain cards explicitly render destination before the customer selects an offer.
- The current client-side direct offer flow relies on reading the trip document. It cannot be kept unchanged after pre-selection trip reads are removed; it must move to a trusted offer endpoint or use a carefully designed rules-backed minimal projection and server-side revalidation.
- Do not remove `validNearbyTrip` from the active rules before the replacement inbox and offer path are implemented and integration-tested, because doing so would stop the current captain dispatch screen. Equally, do not broaden it or weaken rules to make the 16 queries work.

## Required cutover mapping

| Existing client surface | Required replacement |
|---|---|
| `subscribeCaptainTrips()` | Subscribe only to `captainDispatchInbox/{auth.uid}/items`; validate strict payload schema, expiry, ownership, and revision before rendering. |
| Full trip object in captain card | Render only allowlisted fields: trip ID, pickup representation, vehicle type, request age/expiry. Never render destination, customer identity, phone, notes, chat, or payment data pre-selection. |
| `offerPriceDirect()` | Submit an offer through a trusted operation that re-reads authoritative trip/captain/location state and validates current inbox revision, freshness, distance, and trip status. |
| `respondToOfferDirect()` | Preserve customer-only atomic selection; verify pending offer and current eligibility; set the final agreed price from the selected offer; close all competing offers and revoke inbox entries. |
| Captain offline / suspension / stale GPS | Revoke or invalidate inbox entries server-side; client unsubscribes and clears cards immediately as a secondary UX measure. |
| `hydrateUser()` | Start only the authenticated captain's own inbox subscription when approved, online, and location is current; never fall back to a public trips query. |

## Data contract alignment

The current pure helper `buildMinimalDispatchPayload()` emits:
- `tripId`
- `captainUid`
- `pickup: { lat, lng }`
- `requestedAtMs`
- `expiresAtMs`
- optional `vehicleType`

The inbox rules and client decoder must use this exact contract or introduce an explicitly versioned migration. Do not silently mix it with earlier draft fields such as `pickupLat`, `pickupLng`, `dispatchRevision`, or `pickupAreaLabel`.

Recommended next schema revision before implementation:
- add a required integer `schemaVersion` and `dispatchRevision` to the pure contract;
- bind the document path captain UID to `captainUid`;
- keep pickup precision to the minimum required to submit a meaningful price;
- include a server-issued expiry and request timestamp;
- reject unknown fields and expired/replayed revisions.
Any schema change must update the builder, validator, tests, rules, and frontend decoder together.

## Safe implementation order

1. Finalize one versioned inbox payload and its tests.
2. Add Firestore Rules emulator fixtures proving owner-only inbox reads and denying all client inbox writes.
3. Implement a trusted dispatcher and trusted offer operation only after the account owner approves an infrastructure/cost route. Firebase Spark cannot host Cloud Functions; no client-side substitute is acceptable.
4. Add integration tests for fan-out, revocation, stale GPS, distance boundary, retries, and customer selection races.
5. Integrate the frontend behind a default-off feature flag; remove the 16 full-trip listeners and pre-selection destination rendering in the same cutover.
6. Only after the inbox path is verified, remove `validNearbyTrip` full-trip reads from Firestore Rules.
7. Keep the feature disabled until emulator, CI, and two-device tests pass on the exact commit.

## Non-negotiable behavior

- No automatic assignment.
- Multiple eligible captains may submit competing prices.
- Customer sees the offers and chooses the captain and price.
- Only the chosen offer becomes the trip assignment; all other pending offers close.
- The selected offer's price remains the final agreed price.
- No destination or customer contact data is exposed to non-selected captains.
- No production rules change, paid provisioning, Blaze upgrade, or deployment without explicit authorization.

## Current status

This audit is documentation only. It does not implement an inbox, trusted dispatcher, trusted offer endpoint, or rules migration. Current full-trip pre-selection exposure remains until the complete cutover is implemented. PR #10 remains draft and unmerged.
