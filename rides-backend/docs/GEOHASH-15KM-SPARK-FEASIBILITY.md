# Geohash dispatch design — Spark feasibility review

Status: design-only; not production-ready and not merged.
Branch: `experiment/firestore-direct-backend`
Project: `elmagd-dddd4`
Required product behavior: customer requests a ride; multiple eligible nearby captains submit prices; customer chooses one offer; no automatic assignment.

## Decision

Geohash is suitable for candidate discovery and reducing query volume, but **Geohash + client-side filtering on Firebase Spark does not, by itself, provide a secure 15 km privacy boundary**.

Do not replace the currently-denied unsafe query with a broad query. Do not grant every online captain read access to all requested trips and then hide distant trips in JavaScript.

## Candidate index layout

If a trusted writer is available, store a normalized pickup geohash on each trip and index dispatch candidates by geohash prefix:

- Keep the authoritative pickup coordinates on the trip.
- Store a geohash prefix at a documented precision as a *candidate bucket*, not as proof of distance.
- For each captain, compute the set of intersecting prefixes around their fresh location.
- Query only those prefixes, then calculate exact Haversine distance and retain trips at distance <= 15 km.
- Deduplicate trips returned by multiple prefixes using trip ID.
- Recompute the candidate set whenever the captain moves enough to change the covered cells, and refresh location freshness independently.
- Keep customer destination and contact details out of any broad candidate index. Fetch sensitive trip details only after a server-authorized eligibility check.

A precision must not be selected from a single nominal cell width: geohash cell dimensions vary with latitude and longitude, and cells intersecting the 15 km circle can contain points outside it. A conservative candidate set may include false positives internally, but exact distance must be checked before any trip/customer details are disclosed.

## Boundary and leakage analysis

1. A query over neighboring cells is only a candidate search; it cannot establish the exact 15 km circle.
2. A cell that intersects the circle can extend outside it. Reading full trip documents from that cell exposes out-of-radius pickup/destination information before client filtering.
3. A client can be modified or scripted. Haversine filtering in the browser is not an access-control rule.
4. Firestore rules are not filters. A list query must be provably safe for every document it could return. A dynamic per-captain set of geohash prefixes is not proven merely because the client adds a `whereIn` clause.
5. Letting the client write dispatch copies into arbitrary cells is also unsafe unless a trusted mechanism validates that the cell matches the pickup coordinates. Firestore rules do not provide a general geohash encoder / geospatial distance primitive.
6. GPS freshness limits stale locations but do not prove that browser coordinates are authentic.

## Spark-only options assessed

### A. Direct query on `trips` using geohash prefixes

Rejected for sensitive trip documents. It can lower reads, but does not resolve the rules proof problem or the cell-edge disclosure problem.

### B. Public/minimal cell index plus exact trip fetch

Not approved as a secure solution yet. Even a minimal index can reveal trip activity and approximate pickup locations outside 15 km. Also, without a trusted writer, clients can forge or duplicate index entries. This option needs a formal leakage budget and adversarial rules tests before it can be considered.

### C. Per-captain inbox / eligibility documents

This is the cleanest access model: each captain reads only their own inbox, containing eligible trip IDs. However, a trusted component must create and revoke those inbox entries after validating fresh captain location and exact distance. A client cannot safely act as that trusted component. On the current Firebase Spark setup, there is no deployed trusted dispatcher.

## Recommended architecture if Spark-only cannot pass

Keep Firestore Spark for Auth, trip state, offers, and existing pilot data, but introduce a trusted dispatch service only after cost and provider approval. The service should:

1. Receive trip creation and captain location updates.
2. Validate coordinate ranges, freshness, captain approval/online state, and exact Haversine distance.
3. Write only eligible trip IDs into per-captain inboxes (or publish short-lived eligibility records).
4. Re-evaluate eligibility when either side moves or the trip changes state.
5. Never send destination/contact data to non-selected captains.
6. Preserve offer-based selection and enforce one winner atomically in the existing transaction/state model.
7. Expire inbox entries and avoid retaining location history unnecessarily.

Cloud Functions deployment on Firebase requires the Blaze billing plan; do not enable Blaze or create paid resources without explicit approval by the account owner / authorized adult. A separate backend is also a paid-service decision and must not be provisioned without approval.

## Required tests before calling this secure

- Grid/Geohash unit tests at multiple latitudes, including Egypt, and around cell edges/corners.
- For every generated candidate cell, sample points just inside and outside the 15 km circle.
- Verify candidate discovery has no false negatives for in-radius trips.
- Verify no captain can read a trip document or sensitive fields outside the exact 15 km radius.
- Attempt direct document reads, broad collection queries, altered query constraints, stale location, spoofed cell IDs, and forged index writes.
- Test movement across cell boundaries and rapid location changes.
- Test concurrent customer offer selection: exactly one winner; every other pending offer closes.
- Test trip cancellation/terminal state revokes dispatch visibility immediately, independent of TTL cleanup.

## Current status and safeguards

- This document is a design review only; it adds no geohash implementation and makes no Firestore rule changes.
- The existing direct-Firestore nearby-trip query remains intentionally denied.
- PR #10 must remain Draft and unmerged.
- No Firebase rules/functions are deployed; no Blaze plan is enabled.
- No WordPress `/rides/` page, production deployment, real ride, payment, wallet, or MEP file is changed.

## Emulator evidence recorded (2026-12-28)

The current rules test at `rides-backend/functions/test/firestore-rules.test.cjs` seeds:
- one verified, online captain with a fresh `captainLocations/{uid}` record;
- one requested trip inside the conservative coordinate bound;
- one requested trip well outside it.

The test then asserts:
- a direct document read of the in-bound trip succeeds for the verified/online captain;
- a direct document read of the out-of-bound trip fails;
- a pending captain cannot read the in-bound trip;
- a collection query constrained to a small pickup-coordinate rectangle still fails, because Firestore Rules cannot prove that every possible result is within the caller-specific radius.

This is evidence for the current direct-read rule behavior in the emulator, **not** proof that a Geohash dispatch implementation works. No Geohash index or dispatch subscription has been implemented.

CI for head commit `6cc138613cbe2f3c008bf4219a126a3a3c4a8fa2` was checked again:
- Elmagd Rides CI run `52271271961`: completed / success.
- Elmagd Platform R90 preflight run `52271272022`: completed / success.

These are repository CI results only. They do not establish two-device GPS behavior, production Firebase rule deployment, or a secure 15 km list query.
