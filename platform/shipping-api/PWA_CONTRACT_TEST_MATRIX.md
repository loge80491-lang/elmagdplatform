# Shipping PWA/API contract verification matrix

Date: 2026-12-30
Baseline: `main` after PR #41 squash merge
Branch: `work/shipping-pwa-contract-matrix-20261230`

## Purpose

This matrix records the real HTTP paths called by the current Shipping PWA clients before any API-base change. It is a test-planning and traceability artifact, not evidence that every live request/response contract has passed.

## Existing automated coverage

The repository already contains a broad PostgreSQL-backed integration suite at `platform/shipping-api/tests/auth.integration.test.cjs`. It starts the actual HTTP server and exercises real requests against a disposable database. The suite already covers:

- PWA-compatible login aliases, actor/token response, sessions and session revocation.
- Carrier and courier partner application, upload-token resume, private document uploads and admin review/approval.
- Carrier shipment creation using the PWA's snake_case payload and idempotency header.
- Courier discovery, carrier assignment, courier lifecycle, location sharing and owner-scoped location reads.
- Carrier quote requests/offers, guest customer quote creation, access-token offer lookup/acceptance, replay protection and customer disputes.
- Public tracking with restricted response fields.
- Notifications, unread filtering and owner-scoped mark-read.
- Admin dispute listing/review and partner approval/suspension.
- Invalid credentials, wrong-role actions, invalid state transitions, duplicate actions and marketplace route fail-closed behavior.

The suite was extended on this branch to exercise the exact admin-disputes PWA login contract: `identity`, `device_label`, and the expected `actor.kind === "shipping_admin"`, `actor.state === "approved"`, and `token` response aliases. This closes a specific gap where admin dispute API operations had previously been tested using a manually inserted session rather than the PWA login flow.

The existing CI baseline runs are:

- Shipping API container QA: run `52752101484`.
- Shipping isolated API verification: run `52752101762`.
- Shipping Android debug APK build: run `52752101556`.
- WordPress shipping inbox static QA: run `52752101511`.

These runs validate selected API/database/build workflows. They do not prove that every live browser interaction is compatible with an actually deployed Staging runtime.

## PWA route inventory

| Client surface | HTTP operation / route | Authentication | Contract points still required |
| --- | --- | --- | --- |
| Main PWA | `POST /v1/auth/login` | Public credentials | PWA identity/device_label payload; actor/token aliases; pending, suspended, invalid credential errors |
| Main PWA | `POST /v1/auth/logout` | Bearer | Revocation response and repeated logout behavior |
| Main PWA | `GET /v1/auth/sessions` | Bearer | Current-session marker, device label, timestamps, revoked-session behavior |
| Main PWA | `POST /v1/auth/sessions/:id/revoke` | Bearer | Owner scoping, current-session policy, not-found response |
| Main PWA | `POST /v1/partners/applications` | Public | Carrier/courier payloads, validation, duplicate and rate-limit errors |
| Main PWA | `POST /v1/partners/applications/:id/upload-token` | Resume credentials | Pending-owner verification, token shape/expiry, invalid credential response |
| Main PWA | `POST /v1/partners/applications/:id/documents` | Application upload token | Header name, MIME/size/type/expiry validation, private-storage failure behavior |
| Main PWA | `GET /v1/courier/dispatch-profile` | Courier Bearer | Role guard and profile response shape |
| Main PWA | `PATCH /v1/courier/dispatch-profile` | Courier Bearer | Accepted fields and validation errors |
| Main PWA | `GET /v1/carrier/shipments/mine` | Carrier Bearer | Shipment list aliases, address fields, assigned courier summary |
| Main PWA | `GET /v1/courier/shipments/mine` | Courier Bearer | Assigned shipment list and owner scoping |
| Main PWA | `POST /v1/carrier/shipments` | Carrier Bearer | Nested sender/recipient/pickup/destination payload, snake_case fee fields, idempotency |
| Main PWA | `POST /v1/carrier/shipments/assign` | Carrier Bearer | Eligible courier and shipment ownership/error responses |
| Main PWA | `POST /v1/shipments/:id/assign` | Carrier Bearer | Assignment alias parity and conflict handling |
| Main PWA | `POST /v1/carrier/shipments/:id/status` | Courier Bearer | Allowed transitions, invalid transition and ownership errors |
| Main PWA | `GET /v1/carrier/couriers/eligible` | Carrier Bearer | Eligible-courier response shape and filtering |
| Main PWA | `GET /v1/shipping/shipments/:id/location` | Authorized Bearer | Explicit sharing, owner scoping, no-fresh-location response |
| Main PWA | `POST /v1/courier/shipments/:id/location` and `/location/stop` | Courier Bearer | Consent, coordinate validation, explicit stop and clearing behavior |
| Main PWA | `GET /v1/shipping/notifications` | Bearer | Inbox fields, unread count and pagination |
| Main PWA | `PATCH /v1/shipping/notifications/:id/read` | Bearer | Idempotent read and owner scoping |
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

## Remaining verification work

1. Continue extending the existing HTTP integration suite rather than creating a parallel test framework. Add assertions for any PWA route or error shape not already exercised, especially admin login and browser-specific response assumptions.
2. Run the complete integration suite on the PR head and record the latest CI run, not just historical successful run IDs.
3. Add browser-level tests for the actual PWA pages (main app, quote page, tracking page and admin disputes) against an isolated API runtime. The HTTP integration suite alone does not prove DOM wiring, page assets, cookie/origin behavior or browser navigation.
4. Obtain an isolated HTTPS Staging runtime with independent database, private document storage and supervised worker, then execute the same user journeys end to end.
5. Preserve all existing no-production guarantees. Do not change PWA API base or Android URL until the Staging browser tests pass.

## Explicitly not authorized by this matrix

- No PWA API-base or Android URL change.
- No Production deployment or live database migration.
- No Firebase Functions, billing, Render, paid hosting, or secret changes.
- No creation of shipments from HivePress listings or inquiries.
- No OTP/SMS implementation or provider selection.
- No claim that the API or WordPress bridge is deployed.

## Gate status

A broad actor-by-actor HTTP integration suite already exists and is being extended. The new PWA admin-login assertion is pending CI execution on this branch. Browser-level PWA verification and an actual isolated HTTPS Staging E2E run remain open. The APK artifact from the baseline run is a debug build artifact only; it is not evidence of a working deployed Shipping API connection.
