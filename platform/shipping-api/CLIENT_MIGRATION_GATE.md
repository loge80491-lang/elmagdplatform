# Shipping app to isolated API compatibility gate

The existing PWA/Capacitor client in `platform/backend/public/shipping-app/app.js` still targets
the shared backend contract. Do not change its API base or Capacitor deployment URL until the
remaining compatibility work and contract tests are complete.

| Existing client capability | Isolated Shipping API status |
| --- | --- |
| Partner registration | Basic carrier/courier registration exists at `POST /v1/auth/register`; full resumable partner application workflow is not implemented |
| Private partner documents | Not implemented; object-storage provider and private upload grants are still required |
| Login/logout and session inventory/revocation | Implemented at `POST /v1/auth/login`, `POST /v1/auth/logout`, `GET /v1/auth/sessions`, and `POST /v1/auth/sessions/:uuid/revoke` |
| Session inventory/revocation | Not implemented; current API supports current-session logout only |
| Carrier shipment creation/listing | Implemented at `POST /v1/shipments` and `GET /v1/shipments/mine` with idempotent creation |
| Courier dispatch profile | Implemented at `GET/PATCH /v1/courier/dispatch-profile` |
| Courier shipment listing/state updates | Implemented through `GET /v1/shipments/mine` and `POST /v1/shipments/:uuid/state` |
| Carrier assignment/eligible couriers | Implemented at `POST /v1/shipments/:uuid/assign` and `GET /v1/carrier/couriers/eligible` |
| Carrier quote discovery and offers | Implemented at `GET /v1/carrier/shipping-quote-requests`, `GET /v1/carrier/shipping-quote-offers/mine`, and `POST /v1/shipping/quote-requests/:uuid/offers` |
| Guest customer quote flow | Implemented at `POST /v1/customer/quote-requests`, `GET /v1/customer/quote-requests/:uuid/offers`, and `POST /v1/customer/quote-requests/:uuid/accept`; customer receives a one-time access token |
| Public shipment tracking | Implemented at `GET /v1/tracking/:trackingCode` with a privacy-limited response |
| Shipping notifications | Outbox writes exist; delivery worker, recipient mapping, inbox API, and push provider are not implemented |
| Store/marketplace order fulfilment | Not implemented; must be bridged by signed, timestamped, replay-protected, idempotent integration events without shared-database access |\n| OTP login, contact verification and password recovery | Not implemented; no delivery provider, challenge endpoints or recovery flow is active. Password login remains the only active authentication method. |

## Release gate

- Keep the existing PWA/Android client on its current tested contract for now.
- Complete partner document storage and actual PWA payload/response compatibility checks.
- Implement the Shipping notification inbox and an outbox delivery worker with retry/dead-letter handling.
- Verify signed marketplace fulfilment events and replay protection without granting Shipping access to shared schemas.
- Add contract tests using the actual PWA request payloads and response shapes.
- Only after those checks pass, update the PWA API base and build a new Android staging artifact.

No production URL, PWA client, or Android configuration has been switched to the new API by this branch.

## Confirmed client contract mismatches (must be resolved before switching)

- Login client sends `identity` and `device_label`; isolated API accepts `identifier` and `deviceLabel`.
- Partner signup client calls `/v1/partners/applications` and expects an application plus upload token; isolated API currently exposes basic `/v1/auth/register` and returns an operator/session. These flows are not interchangeable.
- Shipment client posts to `/v1/carrier/shipments` with snake_case fields; isolated API expects `/v1/shipments`, camelCase customer identifiers and a mandatory `Idempotency-Key` header.
- Client response handling expects `actor`/`token`; isolated API returns `operator`/`session.token`.

Do not solve these differences with loose aliases or by silently dropping required fields. Introduce a typed client adapter and contract tests for each actor flow, or deliberately migrate the screens and their form requirements to the isolated API contract. Preserve the current shared-backend client until the migration is complete.
