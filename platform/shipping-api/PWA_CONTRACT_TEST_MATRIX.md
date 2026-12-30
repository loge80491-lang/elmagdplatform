# Shipping PWA/API contract verification matrix

Date: 2026-12-30
Baseline: `main` after PR #41 squash merge
Branch: `work/shipping-pwa-contract-matrix-20261230`
Validated PR head: `b8b724df04aa8efa447e5c9b0330e439c7a00402`

## Purpose

This matrix records the real HTTP paths called by the current Shipping PWA clients before any API-base change. It is a test-planning and traceability artifact, not evidence that the live application is deployed or that every browser-to-live-server journey has passed.

## Automated coverage

The PostgreSQL-backed integration suite at `platform/shipping-api/tests/auth.integration.test.cjs` starts the actual HTTP server and exercises requests against a disposable database. Coverage includes:

- PWA-compatible login aliases, actor/token response, sessions and session revocation.
- Carrier and courier partner application, upload-token resume, private document uploads and admin review/approval.
- Carrier shipment creation using the PWA's snake_case payload and idempotency header.
- Courier discovery, carrier assignment, courier lifecycle, location sharing and owner-scoped location reads.
- Carrier quote requests/offers, guest customer quote creation, access-token offer lookup/acceptance, replay protection and customer disputes.
- Public tracking with restricted response fields.
- Notifications, unread filtering and owner-scoped mark-read.
- Admin dispute listing/review and partner approval/suspension.
- Invalid credentials, wrong-role actions, invalid state transitions, duplicate actions and marketplace route fail-closed behavior.

The PR extends this suite to exercise the admin-disputes PWA login contract: `identity`, `device_label`, `actor.kind === "shipping_admin"`, `actor.state === "approved"`, and the `token` response alias.

## Latest CI validation on PR head

Commit `b8b724df04aa8efa447e5c9b0330e439c7a00402` passed all three current PR workflows:

| Workflow | Run ID | Result | Verified scope |
| --- | ---: | --- | --- |
| Shipping API Container QA (Staging) | 52767124298 | PASS | API source checks, isolated API container build/start, missing-secret rejection |
| Shipping isolated API verification | 52767124299 | PASS | Shipping-only PostgreSQL migrations, schema isolation, restricted DB privileges, lifecycle/auth/partner/outbox/webhook tests, browser smoke |
| Elmagd Platform R90 preflight | 52767124429 | PASS | R90 archive/checksum, syntax and release checks, disposable PostgreSQL migrations and live integration suite, API container build |

The shipping isolated workflow also passed its real-browser smoke step for four local PWA pages: main app, customer quote, tracking, and admin disputes. It checked page loading, RTL, key forms, signup interaction and required-field validation. Its API routes were stubbed with deterministic test responses; therefore this is browser/UI smoke coverage, not a full browser-to-running-API end-to-end test.

The database hostname in the isolated Shipping workflow was corrected from `localhost` to the PostgreSQL service hostname `postgres`; the migration and subsequent database checks now pass in CI.

## PWA route inventory

| Client surface | HTTP operation / route | Authentication | Contract points |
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

## Remaining gates

1. Run the four PWA surfaces through a real browser against the running isolated Shipping API, rather than stubbed API responses.
2. Provide an isolated HTTPS Staging runtime with independent database, private document storage and supervised worker, then execute the same user journeys end to end.
3. Only after those gates pass, evaluate API-base and Android URL changes. No URL change is included in this PR.

## Explicit safety boundaries

- No PWA API-base or Android URL change.
- No Production deployment or live database migration.
- No Firebase Functions, billing, Render, paid hosting, or production secret changes.
- No creation of shipments from HivePress listings or inquiries.
- No OTP/SMS implementation or provider selection.
- No claim that the API or WordPress bridge is deployed.
- The Android debug APK artifact is not evidence of a working deployed Shipping API connection.

## Gate status

- [x] Shipping API container QA on current PR head.
- [x] Shipping PostgreSQL migration and isolation checks on current PR head.
- [x] Shipping API integration, authentication, lifecycle, notification outbox and webhook checks.
- [x] Four-page PWA browser/UI smoke against local static pages with stubbed API responses.
- [ ] Browser journeys against the running isolated Shipping API.
- [ ] Isolated HTTPS Staging end-to-end validation.

PR #43 remains open and unmerged. CI success is not a deployment signal.
