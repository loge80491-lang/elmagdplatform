# Shipping app to isolated API compatibility gate

The existing PWA/Capacitor client in `platform/backend/public/shipping-app/app.js` still targets
the shared backend contract. Do not change its API base or Capacitor deployment URL until the
remaining compatibility work and contract tests are complete.

| Existing client capability | Isolated Shipping API status |
| --- | --- |
| Partner registration | PWA-compatible application signup and credential-verified resume are implemented at `POST /v1/partners/applications` and `POST /v1/partners/applications/:uuid/upload-token`; both issue/rotate a 48-hour upload grant |
| Private partner documents | Implemented with a persistent private filesystem directory, single active upload grants, 4 MiB PDF/JPEG/PNG validation, role-specific document types, admin-only download/review, and approval gates for accepted/unexpired required documents. Configure `PRIVATE_DOCUMENTS_DIR` before deployment |
| Login/logout and session inventory/revocation | Native API endpoints exist. Login now also accepts PWA fields `identity` and `device_label`, and returns compatibility aliases `actor` and `token`; this is a limited login bridge, not full PWA compatibility |
| Carrier shipment creation/listing | Legacy PWA `POST /v1/carrier/shipments` now accepts the observed nested sender/recipient/pickup/destination payload, `package_description`, snake_case fee fields, and mandatory idempotency key; it derives an internal carrier subject rather than claiming a customer identity. The exact request shape, replay behavior, and missing-description rejection have integration coverage. PWA list alias `GET /v1/carrier/shipments/mine` returns shipment addresses and assigned courier summary |
| Partner application and document upload | PWA-compatible `POST /v1/partners/applications`, credential-checked upload-token recovery, 48-hour single-token grants, role-specific PDF/JPEG/PNG uploads (4 MiB each, 12 per application), private filesystem storage, and admin-only list/download/review endpoints. Partner approval is blocked until all role-required documents are accepted and driving/vehicle licenses are unexpired. Persistent `PRIVATE_DOCUMENTS_DIR` must be configured outside the public web root before deployment |
| Courier dispatch profile | Implemented at `GET/PATCH /v1/courier/dispatch-profile`; the PWA's `available`, `service_zones`, and `max_active_shipments` fields are accepted and returned |
| Courier shipment listing/state updates | PWA list alias `GET /v1/courier/shipments/mine` and legacy status alias `POST /v1/carrier/shipments/:uuid/status` added with role-scoped ownership and database-enforced transitions; native routes remain available |
| Carrier assignment/eligible couriers | PWA assignment alias `POST /v1/carrier/shipments/assign` accepts `shipment_id`/`courier_id`; native assignment route and eligible-courier lookup remain available |
| Carrier quote discovery and offers | Implemented at `GET /v1/carrier/shipping-quote-requests`, `GET /v1/carrier/shipping-quote-offers/mine`, and `POST /v1/shipping/quote-requests/:uuid/offers` |
| Guest customer quote flow | Implemented at `POST /v1/customer/quote-requests`, `GET /v1/customer/quote-requests/:uuid/offers`, and `POST /v1/customer/quote-requests/:uuid/accept`; customer receives a one-time access token |
| Public shipment tracking | Implemented at `GET /v1/tracking/:trackingCode` with a privacy-limited response |
| Courier live location | Implemented using explicit courier-controlled sharing at `POST /v1/courier/shipments/:uuid/location`, stop at `POST /v1/courier/shipments/:uuid/location/stop`, and owner-scoped read at `GET /v1/shipping/shipments/:uuid/location`; coordinates are hidden after two minutes and cleared on stop and terminal shipment states |
| Disputes | Carrier/courier dispute creation at `POST /v1/shipping/shipments/:uuid/disputes`; customer dispute creation and status lookup at `POST/GET /v1/customer/quote-requests/:uuid/disputes` using the one-time customer access token; admin queue at `GET /v1/admin/disputes?status=...` and review at `POST /v1/admin/disputes/:uuid/review`. Customer ownership is tied to the awarded quote request and its token digest. Integration coverage verifies customer creation, lookup, unauthorized access and duplicate-active-dispute protection. A dedicated Arabic admin browser UI is implemented at `/shipping-app/admin-disputes.html`; it authenticates through `/v1/auth/login`, requires an approved `shipping_admin` role, and uses the existing admin queue/review endpoints. It is still subject to Staging runtime/E2E verification |
| Shipping notifications | Durable operator inbox is implemented at `GET /v1/shipping/notifications` with unread count and `PATCH /v1/shipping/notifications/:uuid/read`; the PWA includes an inbox panel, unread count, read action, and refresh integration. `npm run worker:outbox` delivers transactional outbox events idempotently with retry/backoff and dead-letter state. Push provider delivery remains unimplemented |
| Store/marketplace order fulfilment | Not implemented; courier PWA order panel is temporarily hidden and no longer blocks shipment refresh. Must be bridged by signed, timestamped, replay-protected, idempotent integration events without shared-database access |
| OTP login, contact verification and password recovery | Not implemented; no delivery provider, challenge endpoints or recovery flow is active. Password login remains the only active authentication method. |

## Release gate

- Keep the existing PWA/Android client on its current tested contract for now.
- Configure a persistent private `PRIVATE_DOCUMENTS_DIR` outside the public web root; the upload, resume, admin download/review, and document-gated approval flows now have integration coverage.
- Configure and supervise the separate `npm run worker:outbox` process and validate retry/dead-letter alerting. The durable inbox is already exposed in the PWA UI; push provider delivery remains a separate integration.
- Verify signed marketplace fulfilment events and replay protection without granting Shipping access to shared schemas.
- Add contract tests using the actual PWA request payloads and response shapes for every actor workflow.
- Only after those checks pass, update the PWA API base and build a new Android staging artifact.

No production URL, PWA client, or Android configuration has been switched to the new API by this branch.

## Confirmed client contract mismatches (must be resolved before switching)

- Login field/response aliases have been added and an integration test covers the existing PWA login payload, actor shape, token alias and device label. Other authentication flows still need explicit verification.
- Partner signup client calls `/v1/partners/applications` and expects an application plus upload token; isolated API currently exposes basic `/v1/auth/register` and returns an operator/session. These flows are not interchangeable.
- Shipment client posts to `/v1/carrier/shipments` with snake_case fee fields; the isolated API now has a strict compatibility adapter that requires `package_description`, derives a carrier-scoped internal subject, and still requires the mandatory `Idempotency-Key` header. The PWA form now collects package description.
- PWA shipment list aliases, carrier assignment payload, and role-scoped status alias now have integration coverage. Legacy shipment creation is now covered using the PWA's exact route and payload shape. Dispatch-profile payload shape has integration coverage. Courier location start/update/stop, carrier/courier owner-scoped reads, terminal-state coordinate clearing, and partner dispute creation/validation and the admin open → in-review → resolved workflow now have integration coverage. Marketplace orders and some quote response shapes still require direct contract verification. The isolated API exposes durable read/unread notification records and unread count, populated by the retryable outbox worker; the PWA inbox screen calls these endpoints. Push delivery is not configured.
- The API currently exposes `operator`/`session.token` as its native response and adds `actor`/`token` aliases only to login. List and assignment aliases are scoped to the observed PWA contract; other PWA response contracts remain unverified.

Do not solve remaining differences with loose aliases or by silently dropping required fields. Introduce a typed client adapter and contract tests for each actor flow, or deliberately migrate the screens and their form requirements to the isolated API contract. Preserve the current shared-backend client until the migration is complete.
