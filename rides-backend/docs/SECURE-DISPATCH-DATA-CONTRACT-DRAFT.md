# Secure Dispatch Data Contract (Draft)

Status: design-only; not implemented; not approved for production.
Branch: experiment/firestore-direct-backend

## Purpose

Define the smallest safe data contract for showing a requested trip to an eligible captain before the customer chooses an offer. Preserve the product rule: multiple captains may submit prices; the customer chooses the captain and price; only that choice assigns the trip and closes competing offers.

This proposal does not solve dispatch by itself. A trusted server-side component must create and revoke inbox entries after checking eligibility. A browser client must never be allowed to create an active inbox entry for itself.

## Proposed collections

### 1. trips/{tripId} — authoritative trip

Keep the complete trip here for the customer, administrators, and the assigned captain according to lifecycle rules. Fields may include pickup, destination, customerId, state, vehicleType, offersRevision, requestedAt, captainId, agreedPrice, acceptedOfferId and lifecycle metadata.

**Pre-selection access:** a non-member captain must not be able to read this document. A nearby-captain predicate on this document is insufficient because Firestore Rules authorize document reads, not selected fields.

### 2. captainDispatchInbox/{captainUid}/items/{tripId} — minimal dispatch projection

A trusted dispatcher creates one projection for each eligible captain. Suggested allowlisted fields:

- tripId
- captainUid
- pickupLat and pickupLng (only if the product requires an exact pickup point for a meaningful offer)
- pickupAreaLabel (prefer coarse area if exact coordinates are not required)
- vehicleType
- requestedAt
- dispatchRevision
- expiresAt

Do not include destination coordinates/address, customer phone, customer name, chat contents, private notes, or payment details. Do not copy the entire trip document.

Captain read rule: authenticated UID must equal captainUid in the path, and the captain must still be verified, online, unblocked, and have a fresh location. Inbox writes/deletes: trusted backend only. Clients cannot create, update, or delete inbox entries.

The dispatcher must re-check eligibility at read/offer time where possible; inbox existence alone must not be treated as permanent authorization. Expired or stale entries must be rejected.

### 3. offers/{offerId} — captain price offer

An offer is linked to tripId and captainUid and contains the captain's proposed amount, currency, createdAt, status, and dispatchRevision. A captain may create an offer only if the trusted inbox entry is currently valid and the trip remains requested. Client rules must not permit changing another captain's offer or changing the price after submission.

### 4. trip-private data

Destination, customer contact, and other sensitive details remain in the authoritative trip or a separate protected document. They are available only to the customer, administrators, and the captain selected by the customer, subject to the trip lifecycle. Losing captains must never receive them.

## Permission matrix

| Actor | Full trip before selection | Minimal own inbox | Submit own offer | Destination/contact |
|---|---:|---:|---:|---:|
| Customer who owns trip | Yes | No | No | Yes |
| Eligible nearby captain | No | Yes | Yes, while eligible | No |
| Captain whose offer lost | No | No after revocation | No further changes | No |
| Selected captain | Yes, after assignment | May be removed | No new competing offer | Yes, after assignment |
| Admin | Yes | Admin view only | Admin oversight | Yes |

## Trusted dispatcher responsibilities

1. Receive a trip-created event or a trusted request to dispatch.
2. Validate trip state, coordinates, and vehicle type from authoritative data.
3. Read only verified, online, unblocked captains with fresh server-accepted location records.
4. Calculate exact Haversine distance server-side and include only captains at or within 15 km.
5. Write a minimal inbox item to each eligible captain's own inbox.
6. Re-evaluate and revoke entries when the trip is cancelled/accepted/expired, the captain goes offline or is suspended, or location freshness/eligibility expires.
7. Prevent clients from forging or widening inbox membership.
8. Record dispatch revision and audit metadata without exposing customer data.

Client GPS is not a trusted proof of physical location. A production design needs an explicit threat model for spoofed locations and a policy for location freshness.

## Customer selection and concurrency

The customer remains the only actor who chooses an offer. The final selection must be an atomic transaction or trusted operation that:
- verifies the trip is still requested;
- verifies the selected offer belongs to that trip and its captain;
- verifies the offer is still pending and eligible;
- sets captainId, agreedPrice, acceptedOfferId, and accepted state together;
- closes all competing pending offers;
- ensures concurrent customer taps can produce exactly one winner;
- revokes all dispatch inbox entries after assignment.

Do not replace agreedPrice with a tariff estimate. Do not auto-assign a captain.

## Required negative and concurrency tests

- Nearby captain can read only their own minimal inbox item.
- Nearby captain cannot get the full trip document before selection, even with a guessed trip ID.
- Inbox item contains no destination, customer contact, or chat data.
- Captain A cannot read Captain B's inbox or write an inbox item for either captain.
- Unverified, offline, blocked, stale-location, and >15 km captains receive no active inbox item.
- Client cannot forge an inbox item, modify its revision, extend expiry, or restore a revoked item.
- Broad trip collection queries remain denied to non-member captains.
- Losing captain cannot read protected trip data after selection.
- Selected captain gains only the authorized post-selection access.
- Cancellation, expiry, offline transition, suspension, and location movement revoke or invalidate entries.
- Two simultaneous customer selections result in exactly one winner and one final agreed price.
- Existing customer and admin workflows continue to work.

## Hosting and cost gate

Firebase Spark cannot deploy Cloud Functions. A trusted dispatcher therefore cannot be implemented as a secure client-only workaround. Do not loosen Firestore Rules to expose all requested trips, and do not let clients write their own inbox projections.

Before selecting an implementation provider, compare a server with trusted credentials, operational cost, location-data handling, monitoring, rate limits, and availability. No paid service, Firebase Blaze upgrade, hosting purchase, or production deployment is authorized by this document.

## Current implementation status

- Design only; no inbox collection or dispatcher implemented.
- Current direct-Firestore nearby-trip query remains denied by emulator rules.
- Current full-trip nearby read remains a pre-selection exposure and must be removed as part of a complete migration, not hidden only in the UI.
- PR #10 remains draft and unmerged.
- No Firebase rules/functions deployed from this branch.
- No live rides or payments.
