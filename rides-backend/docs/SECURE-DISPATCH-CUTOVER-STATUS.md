# Secure Dispatch Cutover Status

**Status:** Security boundary tightened; dispatch service and client cutover are not complete.
**Branch:** `experiment/firestore-direct-backend`
**Scope:** This document records the experiment branch only. It does not authorize merge, deployment, Firebase billing changes, or production rollout.

## 1. Pre-selection trip privacy

- The `trips/{tripId}` read rule now allows administrators and trip participants only.
- A captain who has not been selected cannot read the full open trip document, including destination and customer-linked trip fields.
- The previous nearby-trip read exception was removed from the trip document rule.
- Hiding destination fields in the UI is not treated as a security control; Firestore access is the boundary.

## 2. Captain dispatch inbox boundary

- `captainDispatchInbox/{captainUid}/items/{tripId}` is readable only by the authenticated owner of that inbox.
- Client-side create, update, and delete operations are denied.
- The offer-create rule now requires the captain's own matching, unexpired inbox item; a stale or fabricated client-side offer cannot pass this gate.
- A Cloud Functions v2 Firestore create trigger now builds and writes minimal per-captain inbox entries, and an update trigger revokes them when a trip is assigned or closed. These functions are code-only and have not been deployed.

## 3. Client compatibility status

- The previous 16-query direct subscription to the `trips` collection has been removed from the captain UI. The UI now displays an explicit temporary-unavailable state and does not attempt to read full open trip documents.
- The UI now subscribes only to `captainDispatchInbox/{captainUid}/items`, validates the allowlisted payload and expiry, and offers a price without reading the full trip document. Until a trusted dispatcher is deployed and writes inbox entries, the inbox will remain empty.
- Captain offer submission was changed to avoid reading the full trip document: it reads only the captain profile and that captain's own offer, then atomically increments `offersRevision` and creates the offer. Firestore rules remain responsible for validating the trip state and the atomic offer/revision relationship with `get()` / `getAfter()`.
- The existing customer offer comparison and atomic customer selection flow, including `agreedPrice`, must be preserved.

## 4. Required trusted dispatcher

A trusted dispatcher must:
1. Receive a newly requested trip through a trusted event or server-controlled path.
2. Validate captain approval, online status, account blocks, and fresh location.
3. Calculate the 15 km eligibility radius server-side (Haversine or an equivalent accurate distance calculation).
4. Write only an allowlisted minimal payload to each eligible captain's inbox.
5. Enforce expiry, cancellation, assignment, and offer closure without exposing destination/customer contact details before selection.

The pure dispatch eligibility, plan, and payload-contract code is now called by a trusted Cloud Functions adapter in `functions/src/index.ts`. The adapter rechecks trip/captain/location records in transactions, paginates online captains, writes only the allowlisted payload, and revokes inbox copies after assignment/closure. It still requires build, emulator validation, and deployment before it can deliver live requests.

## 5. Verification still required

- Run the new GitHub Actions build/unit workflow and the Firestore Rules Emulator suite against the current branch.
- Verify direct get and list reads of open trip documents fail for unselected captains, including captains with fresh locations.
- Verify inbox owner reads succeed, cross-owner reads fail, and client writes fail.
- Review all frontend call sites that read or offer on a full trip document before selection.
- Integrate a trusted dispatcher and inbox subscription, then run adversarial and two-device tests.
- Verify 15 km boundary behavior, stale GPS rejection, expiry/revocation, multiple competing offers, one customer-selected winner, and unchanged `agreedPrice`.

## 6. Deployment and billing gate

- No Firebase rules or functions deployment is recorded by this change.
- No Cloud Functions deployment or Blaze activation is authorized.
- No paid infrastructure may be provisioned without explicit approval.
- PR #10 remains a Draft and must not be merged or published without explicit approval.

## 7. Latest security-rule test update

The rules test now explicitly asserts that an open-trip collection query is denied as well as a direct document read, and its stale-location test name reflects the actual privacy invariant: location freshness does not grant pre-selection access to the full trip document.

**Important:** The new GitHub Actions workflow has been added, but no run result has yet been confirmed. Neither unit tests nor Firestore Rules Emulator tests should be described as passing until the actual run reports success.
