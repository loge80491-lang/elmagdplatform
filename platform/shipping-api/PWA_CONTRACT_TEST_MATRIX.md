# Shipping PWA/API contract verification matrix

Date: 2026-12-30
Baseline: `main` after PR #41 squash merge
Branch: `work/shipping-pwa-contract-matrix-20261230`

## Purpose

This matrix records the real HTTP paths called by the current Shipping PWA clients before any API-base change. It is a test-planning and traceability artifact, not evidence that every live request/response contract has passed.

## Existing CI baseline

The following GitHub Actions runs completed successfully before PR #41 was merged:

- Shipping API container QA: run `52752101484`.
- Shipping isolated API verification: run `52752101762`.
- Shipping Android debug APK build: run `52752101556`.
- WordPress shipping inbox static QA: run `52752101511`.

These runs validate the source/build and the selected isolated database/API workflows. They do not prove that every PWA route is compatible with a deployed Staging runtime.

## PWA route inventory

| Client surface | HTTP operation / route | Authentication | Contract points still required |
| --- | --- | --- | --- |
| Main PWA | `POST /v1/auth/login` | Public credentials | PWA identity/device_label payload; actor/token aliases; pending, suspended, invalid credential errors |
| Main PWA | `POST /v1/auth/logout` | Bearer | Revocation response and repeated logout behavior |
| Main PWA | `GET /v1/auth/sessions` | Bearer | Current-session marker, device label, timestamps, revoked-session behavior |
| Main PWA | `DELETE /v1/auth/sessions/:id` | Bearer | Owner scoping, current-session policy, not-found response |
| Main PWA | `POST /v1/partners/applications` | Public | Carrier/courier payloads, validation, duplicate and rate-limit errors |
| Main PWA | `POST /v1/partners/applications/:id/upload-token` | Resume credentials | Pending-owner verification, token shape/expiry, invalid credential response |
| Main PWA | `POST /v1/partners/applications/:id/documents` | Application upload token | Header name, MIME/size/type/expiry validation, private-storage failure behavior |
| Main PWA | `GET /v1/courier/dispatch-profile` | Courier Bearer | Role guard and profile response shape |
| Main PWA | `PUT /v1/courier/dispatch-profile` | Courier Bearer | Accepted fields and validation errors |
| Main PWA | `GET /v1/carrier/shipments/mine` | Carrier Bearer | Shipment list aliases, address fields, assigned courier summary |
| Main PWA | `GET /v1/courier/shipments/mine` | Courier Bearer | Assigned shipment list and owner scoping |
| Main PWA | `POST /v1/carrier/shipments` | Carrier Bearer | Nested sender/recipient/pickup/destination payload, snake_case fee fields, idempotency |
| Main PWA | `POST /v1/carrier/shipments/assign` | Carrier Bearer | Eligible courier and shipment ownership/error responses |
| Main PWA | `POST /v1/carrier/shipments/:id/assign` | Carrier Bearer | Assignment alias parity and conflict handling |
| Main PWA | `POST /v1/courier/shipments/:id/status` | Courier Bearer | Allowed transitions, invalid transition and ownership errors |
| Main PWA | `GET /v1/carrier/couriers/eligible` | Carrier Bearer | Eligible-courier response shape and filtering |
| Main PWA | `GET /v1/shipping/shipments/:id/location` | Authorized Bearer | Explicit sharing, owner scoping, no-fresh-location response |
| Main PWA | `GET /v1/shipping/notifications` | Bearer | Inbox fields, unread count and pagination |
| Main PWA | `POST /v1/shipping/notifications/:id/read` | Bearer | Idempotent read and owner scoping |
| Main PWA | `GET /v1/carrier/shipping-quote-requests` | Carrier Bearer | Open quote request shape and pagination |
| Main PWA | `GET /v1/carrier/shipping-quote-offers/mine` | Carrier Bearer | Offer list and status aliases |
| Main PWA | `POST /v1/shipping/quote-requests/:id/offers` | Carrier Bearer | Amount/note payload, request ownership and closed-request errors |
| Customer quote page | `POST /v1/customer/quote-requests` | Guest | camelCase payload, customerAccessToken shape and validation/rate-limit errors |
| Customer quote page | `GET /v1/customer/quote-requests/:id/offers` | Customer access token | Header name, request state and offer response fields |
| Customer quote page | `POST /v1/customer/quote-requests/:id/accept` | Customer access token | offerId payload, idempotency/concurrency, shipment tracking response |
| Customer quote page | `GET /v1/customer/quote-requests/:id/disputes` | Customer access token | Ownership and dispute response fields |
| Customer quote page | `POST /v1/customer/quote-requests/:id/disputes` | Customer access token | Validation, duplicate/closed state and response shape |
| Tracking page | `GET /v1/tracking/:trackingCode` | Public tracking code | Tracking object, event list, invalid/not-found behavior |
| Admin disputes page | `GET /v1/admin/disputes?status=:status` | Shipping admin Bearer | Admin role guard, filters and list response |
| Admin disputes page | `POST /v1/admin/disputes/:id/review` | Shipping admin Bearer | Allowed transitions, note validation and audit response |

## Required execution plan

1. Add an executable contract test harness that sends the exact payloads and headers produced by each PWA surface against the isolated API and asserts status codes, JSON keys/types, and error codes.
2. Cover each actor independently: guest, carrier, courier, customer-token holder, and shipping administrator.
3. Include negative cases: missing/invalid credentials, wrong actor, cross-owner access, invalid payloads, stale/expired tokens, duplicate submissions, rate limits, invalid state transitions, and unavailable private storage.
4. Run the suite against a disposable PostgreSQL database in CI. Preserve all current isolation and no-production guarantees.
5. Only after CI contract coverage is complete, execute the same flows against an isolated HTTPS Staging deployment and browser-test the PWA.

## Explicitly not authorized by this matrix

- No PWA API-base or Android URL change.
- No Production deployment or live database migration.
- No Firebase Functions, billing, Render, paid hosting, or secret changes.
- No creation of shipments from HivePress listings or inquiries.
- No OTP/SMS implementation or provider selection.
- No claim that the API or WordPress bridge is deployed.

## Gate status

The baseline CI/build step has passed. Full actor-by-actor PWA contract verification and an actual isolated Staging E2E run remain open. The APK artifact from the baseline run is a debug build artifact only; it is not evidence of a working deployed Shipping API connection.
