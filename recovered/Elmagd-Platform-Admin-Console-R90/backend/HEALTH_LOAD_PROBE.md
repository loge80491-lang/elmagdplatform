# Isolated health endpoint load probe

This dependency-free script is a bounded first load probe for the mobility API health endpoints.

## Local run

From `backend/` with the API running locally (Node.js 20+):

```bash
LOAD_TEST_BASE_URL=http://127.0.0.1:8080 node scripts/health-load-probe.js
```

Defaults: 5 workers for 15 seconds. Local limits: 25 workers and 120 seconds.

## Disposable staging only

Remote targets require both explicit acknowledgements:

```bash
ALLOW_STAGING_LOAD_TEST=1 CONFIRM_DISPOSABLE_STAGING=YES LOAD_TEST_BASE_URL=https://YOUR-DISPOSABLE-STAGING-HOST node scripts/health-load-probe.js
```

Remote limits: 10 workers and 60 seconds. Production `elmagdeg.com` hosts are blocked. Never target production or shared customer environments.

## Measurements

- `GET /health/live`
- `GET /health/ready` (includes a database connectivity check)
- Request count, failures, HTTP status counts, throughput, and p50/p95/p99 latency.

The probe does not create accounts, trips, offers, payments, or mutate data.

## Limits

This is not a capacity certification, soak test, dispatch benchmark, or SLO. Full workflow load testing requires a dedicated disposable database, synthetic fixtures, explicit resource ceilings, and verified cleanup. No test runs automatically against Neon or production.
## Two-captain acceptance race (one-shot fixture)

`scripts/mobility-acceptance-race.js` sends exactly two simultaneous `POST /v1/mobility/trips/{id}/accept` requests using two distinct captain tokens. It expects one HTTP 200 and one HTTP 409.

This consumes the pre-seeded trip fixture if successful. It does not create a trip, account, or token. Use only a disposable local database or a dedicated disposable staging environment with a fixture prepared specifically for this test.

Required environment variables:

- `MOBILITY_TEST_BASE_URL` (defaults to `http://127.0.0.1:8080`)
- `RACE_TRIP_ID` (UUID of a pre-seeded trip with active offers for both test captains)
- `CAPTAIN_A_TOKEN` and `CAPTAIN_B_TOKEN` (distinct test-captain bearer tokens)
- `CONFIRM_FIXTURE_WILL_BE_CONSUMED=YES`
- For remote staging only: `ALLOW_STAGING_RACE_TEST=1` and `CONFIRM_DISPOSABLE_STAGING=YES`

Run from `backend/`:

```bash
CONFIRM_FIXTURE_WILL_BE_CONSUMED=YES RACE_TRIP_ID=... CAPTAIN_A_TOKEN=... CAPTAIN_B_TOKEN=... node scripts/mobility-acceptance-race.js
```

Never pass production credentials or target production. The script blocks `elmagdeg.com` hosts and sends exactly two requests. It does not print tokens. A failed assertion consumes/invalidates the fixture for investigation; provision a new disposable fixture before rerunning.