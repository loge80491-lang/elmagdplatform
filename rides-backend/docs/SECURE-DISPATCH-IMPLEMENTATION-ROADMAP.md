# Secure dispatch inbox — staged implementation and verification plan

Status: planning artifact; no runtime implementation is authorized by this document.
Branch: `experiment/firestore-direct-backend`
Related specification: `PER-CAPTAIN-DISPATCH-INBOX-SECURITY-SPEC.md`

## Stage 0 — freeze the unsafe surface

**Goal:** preserve the current fail-closed behavior while designing the replacement.

Tasks:
- Keep broad `trips` collection queries denied for non-members.
- Keep direct captain acceptance removed.
- Keep customer-controlled offer selection as the only assignment path.
- Do not add client-side Geohash filtering as a substitute for access control.
- Capture current emulator tests and CI status as baseline evidence.

Exit criteria:
- Existing direct read / query negative tests remain green.
- No change to production Firebase rules or WordPress embeds.

## Stage 1 — isolate dispatch domain contracts (no provider dependency)

**Goal:** define deterministic, testable pure logic before selecting infrastructure.

Suggested pure functions:
- `validateCoordinate(lat, lng)`
- `haversineKm(a, b)`
- `isCaptainEligible(captain, location, now)`
- `isTripDispatchable(trip, now)`
- `isWithinDispatchRadius(captainLocation, pickup, radiusKm = 15)`
- `buildInboxEntry(captainUid, tripId, eligibilityVersion, timestamps)`

Requirements:
- Reject NaN, Infinity, strings, out-of-range latitude/longitude, and missing values.
- Use a documented Earth-radius constant and one shared distance implementation.
- Treat exactly 15.0 km as inside only if product policy explicitly retains inclusive boundary; test 14.999, 15.000, and 15.001 km.
- Never trust a client-supplied distance, eligibility flag, geohash, or inbox status.
- Make time injectable in tests; avoid tests depending on wall-clock timing.

Exit criteria:
- Unit tests for Egypt coordinates, equator, high latitudes, antimeridian, poles, cell edges/corners, malformed values, and exact radius boundary.
- Deterministic test vectors documented with expected results.
- No Firebase writes in this stage.

## Stage 2 — authorization and schema proof in emulator

**Goal:** prove that clients cannot forge dispatch eligibility.

Tasks:
- Add proposed inbox schema to test fixtures only.
- Add rules tests for owner-only inbox reads.
- Deny all client create/update/delete operations that could activate or alter eligibility.
- Deny reads of trip details based solely on inbox existence if the authoritative captain/trip eligibility check is stale or false.
- Test direct ID guessing, broad list queries, forged inbox records, changed expiry/version, and cross-captain reads.
- Confirm destination and contact fields are not returned by the pre-selection payload.

Exit criteria:
- All positive and negative emulator tests pass.
- Rules test output proves the client cannot create an active inbox item.
- No test relies on UI hiding fields; assertions inspect actual returned data.

## Stage 3 — choose a trusted dispatcher only after cost approval

**Goal:** select the execution boundary that can safely create inbox entries.

Options to evaluate, without provisioning:
- Firebase Cloud Functions / Cloud Run (billing plan and usage implications documented).
- Existing independently hosted backend (provider, region, secrets management, uptime, and recurring cost documented).

Decision criteria:
- Trusted service identity and least-privilege Firestore permissions.
- Idempotent event processing and retry behavior.
- Atomic or safely repeatable inbox creation/revocation.
- Location update throughput and dispatch fan-out limits.
- Observability, abuse controls, privacy retention, and operational ownership.
- Monthly cost estimate and payment method accepted by provider.

Gate:
- No Blaze upgrade, paid account, service provisioning, or payment configuration without explicit approval from the account owner / authorized adult.

## Stage 4 — implement server-side eligibility and inbox lifecycle

Only after Stage 3 approval:
- Implement trusted trip-created and captain-location-updated handlers.
- Query coarse candidates internally, then apply exact Haversine check before creating any captain inbox entry.
- Revalidate captain status, location freshness, trip state, and distance before returning trip details and before accepting an offer.
- Make duplicate events idempotent.
- Revoke on offline/suspension/block/stale location/trip cancellation/assignment/closure/out-of-range movement.
- Add bounded retries and dead-letter/failed-event observability.
- Ensure dispatch never writes trip assignment or price fields.

Exit criteria:
- Integration tests cover duplicate delivery, out-of-order events, transient failures, and concurrent state changes.
- No sensitive trip data is delivered to a non-eligible captain.

## Stage 5 — client integration behind a disabled feature flag

Only after Stages 0–4 pass:
- Replace broad trip query with subscription to the signed-in captain's own inbox.
- Resolve each inbox trip ID through the minimal authorized details endpoint.
- Display eligible requests and allow captain to submit an offer only.
- Keep customer offer comparison and selection unchanged.
- Do not expose destination or customer contact details before selection.
- Feature flag defaults off; no production activation.

Exit criteria:
- Existing customer and captain flows remain intact.
- Captains cannot directly accept or assign.
- No duplicate trip cards from overlapping candidate cells.
- Offline/sign-out stops subscriptions and clears sensitive in-memory data.

## Stage 6 — adversarial and two-device validation

Scenarios:
- Two approved captains within range receive the same trip and both can submit offers.
- A captain outside range receives no trip details.
- Captain moves from inside to outside range while a card is open.
- Captain goes offline or becomes suspended while an inbox entry exists.
- Customer cancels while an offer is being submitted.
- Customer selects one of two concurrent offers; exactly one wins.
- Stale, forged, duplicated, or replayed inbox events fail closed.
- Location permission denied, unavailable, delayed, or inaccurate.
- Network reconnect rehydrates only currently eligible inbox entries.

Evidence:
- Emulator logs and test reports.
- Two physical devices with permission states recorded.
- Read audit showing no out-of-radius trip details.
- CI run tied to exact commit SHA.

## Stage 7 — release gate

Release requires all of the following:
- Security spec and implementation reviewed.
- Full automated test suite green on the exact release commit.
- Two-device tests pass.
- Cost/provider decision approved by account owner.
- Production rules and service deployment explicitly authorized.
- Rollback procedure and feature-flag disable path tested.
- No changes to WordPress `/rides/`, MEP, unrelated platform pages, or payment flows.

Until every gate is met, status remains **not production-ready**.

## Non-goals

- No automatic captain assignment.
- No public trip map or global open-trip feed.
- No client-trusted Geohash or GPS eligibility.
- No automatic fare tariff; captains offer prices and customer chooses.
- No wallet top-up or live payment integration.
- No Firebase billing upgrade or paid backend provisioning without approval.
