# Shipping PWA/API contract verification matrix

Date: 2026-12-31
Baseline: `main` after PR #41 squash merge
Branch: `work/shipping-pwa-contract-matrix-20261230`
Validated PR head: `452953baea9f20c4765b1bb4ace934b526edd0b9`

## Purpose

This matrix records the real HTTP paths called by the current Shipping PWA clients and their tested API contracts. It is a test-planning and traceability artifact, not evidence that the live application is deployed or that every browser-to-live-server journey has passed.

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

## Latest CI validation on implementation head

Implementation commit `452953baea9f20c4765b1bb4ace934b526edd0b9` passed all four workflows:
 
| Workflow | Run ID | Result | Verified scope |
| --- | ---: | --- | --- |
| Shipping API Container QA (Staging) | 52943178699 | PASS | Isolated container build and verification that startup rejects missing secrets |
| Shipping isolated API verification | 52943178761 | PASS | Syntax, Shipping-only PostgreSQL migrations, schema isolation, restricted DB privileges, lifecycle/auth/partner/outbox/webhook checks and PWA browser journeys |
| Elmagd Platform R90 preflight | 52943178708 | PASS | R90 archive/checksum, syntax and release checks, disposable PostgreSQL migrations and live integration suite, API container build |
| Shipping Android APK (Staging) | 52943178744 | PASS | Dedicated Capacitor Android debug APK build; artifact `18320274517` uploaded |

A subsequent documentation-only commit, `a4173b6e7a48fb76232efcd0a78378167addf7a1`, corrected this matrix and did not change application code. The workflows above validate the implementation commit; GitHub may run the workflows again for the documentation update.

The shipping isolated workflow passes the real-browser journeys through the actual PWA pages and the running Shipping API process backed by disposable PostgreSQL, with no API route stubs. Coverage includes carrier login/dashboard refresh and shipment creation; public tracking; guest quote-request creation; carrier offer publication; customer retrieval and acceptance; shipping-admin login and dispute-list retrieval; partner application submission and three private document uploads; admin document review and partner approval; carrier assignment to an eligible courier; and courier pickup, in-transit and delivered transitions. This is end-to-end coverage inside CI's isolated environment, not evidence of an externally deployed HTTPS Staging service.

The database hostname in the isolated Shipping workflow is the PostgreSQL service hostname `postgres`. The Android Capacitor configuration targets `https://elmagdeg.com/shipping-app/` rather than the WordPress root, with cleartext traffic disabled. The generated artifact is a debug APK, not a signed release build.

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

1. Provide an isolated HTTPS Staging runtime with an independent database, private document storage and supervised worker, then execute the same user journeys against that deployed runtime.
2. Install and verify the dedicated `/shipping-app/` route on the Staging origin, then validate the Android debug build on a physical device against that Staging service.
3. After Staging acceptance, prepare a separately signed release APK and review production release prerequisites. This PR does not deploy Staging or Production.

## Explicit safety boundaries

- The Android URL is explicitly set to the dedicated `/shipping-app/` route; no Production deployment or live API migration is included.
- No Production deployment or live database migration.
- No Firebase Functions, billing, Render, paid hosting, or production secret changes.
- No creation of shipments from HivePress listings or inquiries.
- No OTP/SMS implementation or provider selection.
- No claim that the API or WordPress bridge is deployed.
- The Android debug APK artifact is not evidence of a working deployed Shipping API connection or physical-device acceptance.

## Gate status

- [x] Shipping API container QA on the validated implementation head (`52943178699`).
- [x] Shipping PostgreSQL migration and isolation checks on the validated implementation head (`52943178761`).
- [x] Shipping API integration, authentication, lifecycle, notification outbox and webhook checks.
- [x] PWA browser-to-API journeys across four pages against the running PostgreSQL-backed isolated Shipping API, without API stubs (`52943178761`).
- [x] Guest quote offer publication and acceptance, followed by tracking of the resulting shipment.
- [ ] Isolated HTTPS Staging end-to-end validation.
- [x] Partner document upload/review, courier assignment and shipment lifecycle browser coverage passed on the validated implementation head.
- [x] Android debug APK build completed and artifact `18320274517` uploaded; this is not a signed release APK.

PR #43 remains open and unmerged. CI success is not a deployment signal.
