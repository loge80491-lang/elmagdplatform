# Mobility lifecycle acceptance map

This document records the lifecycle implemented by the current API routes and separates existing automated database coverage from release checks that still require an isolated disposable environment.

## API transition map

| Stage | Route | Expected transition / guard |
|---|---|---|
| Customer requests a trip | `POST /v1/mobility/trips` | Customer role; pickup and destination required; idempotency key; route quote; create trip and dispatch attempt in one transaction. |
| Captain views offers | `GET /v1/mobility/trips/available` | Captain role; only unexpired offers for trips still in offered state and without an assigned captain. |
| Captain accepts | `POST /v1/mobility/trips/{id}/accept` | Captain role; atomic acceptance; issues an encrypted pickup code with expiry. A competing acceptance must lose. |
| Captain rejects offer | `POST /v1/mobility/trips/{id}/offer` | Only action `reject`; active offer becomes declined and dispatch is attempted again. |
| Captain arrives | `POST /v1/mobility/trips/{id}/status` with `state=arriving` | Only assigned captain; accepted → arriving. |
| Rider retrieves pickup code | `GET /v1/mobility/trips/{id}/pickup-code` | Owning customer only; accepted/arriving trip; rate-limited; unexpired code only. |
| Captain starts trip | `POST /v1/mobility/trips/{id}/start` | Assigned captain; arriving state; six-digit code; unexpired code; successful start clears the one-time code. |
| Captain completes | `POST /v1/mobility/trips/{id}/status` with `state=completed` | Assigned captain; in_progress → completed. |
| Captain confirms cash | `POST /v1/mobility/trips/{id}/cash-received` | Completed cash trip with pending payment only; records receipt and then attempts idempotent commission accrual. |
| Customer/captain rates | `POST /v1/mobility/trips/{id}/rating` | Participant only; completed trip; score 1–5; one rating per participant per trip. |

## Cancellation and reassignment

- Customer cancellation is allowed in requested, offered, accepted, or arriving states; it closes live offers and clears live location and pickup-code credentials.
- Captain cancellation is allowed in accepted or arriving states; it clears live assignment/location/credentials and requests a new dispatch attempt.
- Cancellation is not a substitute for trip completion and is not available after the trip enters in_progress.
- Invalid or duplicate transitions should return conflict responses and must not create duplicate state-change events.

## Existing automated coverage found in the repository

The PostgreSQL integration suite already includes tests for atomic acceptance, concurrent acceptance, nearest-captain dispatch, concurrent dispatch, offer expiry, stale captain presence, customer cancellation versus acceptance, duplicate customer cancellation, and dispatch/acceptance lock ordering.

The added test `pickup-code and cash-receipt fields enforce complete atomic bundles` checks:
- Partial pickup-code metadata is rejected by the database constraint.
- A complete pickup-code bundle can be stored and cleared together.
- Marking cash paid without receipt metadata is rejected.
- Commission accrual is blocked while payment remains pending.
- A complete cash-receipt record is accepted.

These PostgreSQL integration checks require `TEST_DATABASE_URL`; they are not proof of a passing run unless the database-backed job reports success.

## Remaining release gates

1. API-level HTTP lifecycle assertions are now present for wrong-code rejection, explicit expiry (`pickup_code_expired`), successful one-time start, and replay rejection (`409`). These assertions are in the PostgreSQL integration suite and remain unverified until run with `TEST_DATABASE_URL` against a disposable database.
2. Verify role and ownership boundaries for every route (customer, assigned captain, unrelated captain, and admin).
3. Verify customer and captain cancellation paths, including reassignment, with real HTTP requests against a disposable database.
4. Verify cash receipt and bilateral rating endpoints, duplicate submission behavior, and commission idempotency without changing the configured commission rate.
5. Run concurrency and recovery tests against a disposable database only; capture database state before/after and prove cleanup.
6. Run GPS freshness, stale-location privacy/retention, device/network interruption, and dispatch timeout tests separately.
7. Do not test against production, do not provision real accounts/rides, and do not apply migration `020_captain_documents.sql`.

## Safety

No hosting provider, API deployment, live customer traffic, payment processing, or production database is required for this acceptance plan. Keep all test identities, tokens, trips, and database fixtures synthetic and disposable.
