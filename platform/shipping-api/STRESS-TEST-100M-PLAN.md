# Shipping 100M Test Campaign — Execution Plan

Date: 2026-12-31
Scope: Elmagd smart transportation and shipping platform
Status: Plan only — no 100-million-request campaign has been executed.

## 1. What “100 million tests” means

Do not equate repeated assertions, generated records, and HTTP requests. The campaign target is **100,000,000 measured HTTP transactions** across controlled test phases, with business invariants checked continuously. A transaction is one request/response pair; retries are counted separately and must be reported.

This target is not a claim that the current system can sustain 100 million requests, nor that 100 million requests are a meaningful single test. It is a cumulative campaign target requiring staged execution, capacity planning, cost approval, and a dedicated isolated runtime.

## 2. Existing verified baseline

The existing CI suite already covers:
- Authentication, session lifecycle and role/ownership guards.
- Carrier and courier partner applications and private document uploads/review.
- Shipment creation, idempotency, courier discovery and assignment.
- Courier pickup, in-transit and delivered lifecycle transitions.
- Quote requests, offers, customer acceptance and resulting tracking.
- Notifications, disputes, store-webhook validation and fail-closed marketplace routes.
- Browser journeys against a real API process backed by disposable PostgreSQL.
- Container build, migrations, API health and Outbox worker process health.

The latest known CI run for PR #49 passed the isolated Docker/PostgreSQL runtime checks. This is CI evidence only; it is not a deployed HTTPS staging acceptance test.

## 3. Test campaign layers

### A. Deterministic correctness
Run the existing integration and browser suites repeatedly against disposable databases. Preserve invariants:
- A shipment has one valid owner and an auditable lifecycle.
- Duplicate idempotency keys do not create duplicate shipments or charges.
- Only eligible couriers can be assigned.
- Invalid and out-of-order state transitions are rejected.
- Customers can only access their own quote and tracking capabilities.
- Private documents and location data remain access-controlled.
- Outbox retries do not silently lose events or create duplicate side effects.

### B. API load and soak
Exercise only documented routes on an isolated HTTPS staging origin:
- Health/readiness and authenticated read paths.
- Shipment create/list and courier eligibility/assignment.
- Status transitions and public tracking.
- Quote create/offer/accept.
- Notification inbox and read acknowledgements.
- Partner application/document flows at controlled rates.

Use a workload mix derived from measured product usage, not an arbitrary uniform distribution. Run ramp, steady-state, spike, and long-duration soak phases. Record request rate, p50/p95/p99 latency, error rate, timeouts, CPU, memory, DB pool usage, PostgreSQL locks, query latency, queue depth, worker lag, and webhook delivery outcomes.

### C. Concurrency and resilience
Test simultaneous shipment creation, duplicate submissions, competing courier assignments, concurrent status updates, token expiry/revocation, worker restarts, transient DB/network failures, and webhook retries. Verify database constraints and idempotency under race conditions.

### D. Security and privacy
Test authentication bypass, role escalation, cross-tenant/object access, replayed webhook signatures, stale timestamps, oversized payloads, malformed JSON, upload MIME/size limits, rate limits, secret leakage in logs, and location/document access controls. Use synthetic identities and documents only.

### E. Browser and Android acceptance
Run browser journeys against the deployed staging origin, then install the staging-targeted Android build on physical Android devices. Verify login, create shipment, assign courier, pickup, in-transit, delivered, tracking, notifications, offline/reconnect behavior, and session revocation. A successful APK build alone is not device acceptance.

## 4. Staged execution gates

1. **Gate 0 — readiness:** dedicated HTTPS staging host, isolated PostgreSQL, private document storage, supervised worker, monitoring, backups, test accounts, and written load budget.
2. **Gate 1 — smoke:** run existing API and browser suites on deployed staging; no production data.
3. **Gate 2 — baseline:** low-rate load test and capture baseline latency/resource metrics.
4. **Gate 3 — stepped load:** increase concurrency in controlled steps; stop on agreed error, latency, resource, or queue-lag limits.
5. **Gate 4 — soak/resilience:** sustained load plus controlled worker/API restarts and transient dependency failures.
6. **Gate 5 — cumulative scale:** only after prior gates pass, accumulate the 100,000,000-transaction campaign in bounded runs, with per-run reports and checkpoints.
7. **Gate 6 — acceptance:** reconcile shipment counts, lifecycle events, notifications, webhook outcomes, and database invariants; complete physical-device acceptance.

## 5. Safety and stop conditions

- Never point stress tools at Production or the public company website.
- Never use real customer personal data, live payment methods, or real carrier/courier notifications.
- Use separate staging secrets and synthetic records; clean up test data between campaigns.
- Set explicit request-rate, concurrency, duration, and spend limits before each run.
- Stop immediately on unexpected production traffic, data leakage, runaway queue growth, DB exhaustion, sustained elevated 5xx/timeouts, or resource exhaustion.
- Do not run 100 million requests from GitHub-hosted CI. CI is for deterministic bounded checks; large-scale load requires a dedicated load generator and isolated target.
- No external load campaign should begin until the user has an isolated staging host and approves the resource/cost budget.

## 6. Required report per run

Each run must publish:
- Run ID, commit SHA, staging build/version, region and runtime sizing.
- Workload profile, request count, concurrency, duration and generator count.
- Successful/failed requests, status-code distribution and retries.
- p50/p95/p99 latency, throughput and timeout rate.
- CPU, memory, DB connections/locks/query latency and storage usage.
- Outbox depth/age, callback attempts, delivered/failed events and duplicate effects.
- Shipment lifecycle reconciliation and invariant violations.
- Findings, severity, reproduction steps and remediation owner.

## 7. Current blockers

- No dedicated continuously running HTTPS Shipping API staging runtime has been verified.
- WordPress Event Inbox plugin is not confirmed installed/active on an isolated staging site.
- Real callback delivery and queue-drain behavior are not yet proven by the worker process-presence healthcheck.
- Physical Android device acceptance is not confirmed.
- No approved load-generator infrastructure, workload budget, or spend ceiling is defined.

## 8. Honest completion criteria

The campaign may be called “100 million transactions completed” only after run reports sum to at least 100,000,000 measured HTTP request/response transactions against the isolated staging target, with failures included in the total and separately reported. Passing 100 million requests does not by itself establish correctness; all business invariants and acceptance gates must also pass.
