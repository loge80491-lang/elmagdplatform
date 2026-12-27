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