# Elmagd Shipping API

Independent HTTP process for the Elmagd shipping company. This package must not import
or start the shared `platform/backend/src/server.js` process.

## Runtime requirements

- Node.js 20+
- A dedicated PostgreSQL database used only by this service
- Apply migrations with `npm run migrate` from this directory
- Set `DATABASE_URL` to the dedicated Shipping database
- Set `SESSION_TOKEN_PEPPER` to a randomly generated secret of at least 32 characters
- Set `PGSSLMODE=verify-full` for production TLS and provide the platform's trusted CA configuration
- Set `PRIVATE_DOCUMENTS_DIR` to a persistent directory outside the public web root; partner document uploads fail closed if it is missing
- Set `PORT` if the runtime does not provide it

The migration runner requires explicit `MIGRATION_CONFIRM_DATABASE` and checks the connected
database identity. The database name must include "shipping". Never point it at the shared
platform database.

## Store webhook integration (Staging-gated)

- Set `STORE_WEBHOOK_KEYS_JSON` to a JSON object mapping key IDs to independent random secrets of at least 32 characters. Keep secrets in the runtime secret manager, never in Git, WordPress JavaScript, or the Android app.
- Set `STORE_DEFAULT_CARRIER_ID` to the UUID of one approved carrier in this Shipping database. The webhook fails closed with 503 until configured.
- WordPress sends `POST /v1/integrations/store/events` with `X-Elmagd-Key-Id`, Unix-seconds `X-Elmagd-Timestamp`, and `X-Elmagd-Signature: sha256=<hex HMAC-SHA256>` over the exact bytes `timestamp + "." + raw JSON body`.
- The event contract is `issuer=elmagdeg-store`, `schema_version=1`, `event_type=store.order.ready_for_shipping`, a UUID `event_id`, a recent ISO `issued_at`, and `data` containing a stable `store_order_id`, sender, recipient, pickup, destination, and package description. Optional COD amount defaults to zero. The API never trusts a carrier ID from WordPress.
- A five-minute signature/body timestamp window, constant-time signature check, per-key rate limit, inbox event-ID uniqueness, per-order transaction lock, and `(issuer, store_order_id)` unique link prevent replay and duplicate shipments. Same-order identical retries return the existing shipment; changed payloads conflict.
- Only the ready-for-shipping inbound event is enabled. Outbound shipment-created/status events use the durable outbox worker and signed HTTPS callbacks. Configure `STORE_ORDER_WEBHOOK_URL`, `STORE_ORDER_WEBHOOK_KEY_ID`, `STORE_ORDER_WEBHOOK_SECRET` (at least 32 characters), and `STORE_ORDER_WEBHOOK_ALLOWED_HOSTS` (comma-separated exact host allowlist). Non-HTTPS or non-allowlisted targets fail closed. Non-2xx responses remain retryable and eventually enter dead-letter handling. WordPress must provide an idempotent receiver that verifies the same timestamp + raw-body HMAC contract.

## Outbound store callback

The outbox worker delivers `shipping.store_order.shipment_created` and `shipping.store_order.status.*` events to the configured WordPress receiver. It signs the exact JSON body with HMAC-SHA256 over `timestamp + "." + raw body`, sends the key ID/timestamp/signature headers, rejects redirects, and requires an HTTPS hostname in the explicit allowlist. A 2xx response acknowledges delivery; failures use the existing exponential retry/dead-letter policy. No callback is sent until all four runtime variables are configured.

## Current endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/healthz` | Database/schema readiness |\n| POST | `/v1/integrations/store/events` | Receive signed store order readiness events (requires a configured approved default carrier) |
| POST | `/v1/auth/register` | Register a carrier or courier; starts as pending |
| POST | `/v1/partners/applications` | PWA partner application signup and single active upload grant |
| POST | `/v1/partners/applications/:uuid/upload-token` | Verify application identity/password and rotate the 48-hour upload grant |
| POST | `/v1/partners/applications/:uuid/documents` | Upload a private PDF/JPEG/PNG partner document (4 MiB maximum) |
| POST | `/v1/auth/login` | Password login by E.164 phone or email |
| GET | `/v1/auth/me` | Read the authenticated operator |
| POST | `/v1/auth/logout` | Revoke the current session |
| GET | `/v1/auth/sessions` | List active sessions for the authenticated operator |
| POST | `/v1/auth/sessions/:uuid/revoke` | Revoke another active session owned by the authenticated operator |
| POST | `/v1/shipments` | Create a shipment as an approved carrier |
| GET/PATCH | `/v1/courier/dispatch-profile` | Read/update courier availability, service zones, and capacity |
| GET | `/v1/carrier/couriers/eligible` | Find approved available couriers matching pickup/destination zones and capacity |
| POST | `/v1/customer/quote-requests` | Create a guest customer quote request and receive a one-time access token |
| GET | `/v1/customer/quote-requests/:uuid/offers` | Retrieve offers using the private customer access token |
| POST | `/v1/customer/quote-requests/:uuid/accept` | Atomically accept one offer and create its shipment |
| GET | `/v1/carrier/shipping-quote-requests` | List open, unexpired quote requests not yet offered on by this carrier |
| GET | `/v1/carrier/shipping-quote-offers/mine` | List this carrier's submitted quote offers |
| POST | `/v1/shipping/quote-requests/:uuid/offers` | Submit one quote offer per carrier/request |
| POST | `/v1/shipments/:uuid/assign` | Atomically assign an available, approved courier as the owning carrier |
| POST | `/v1/shipments/:uuid/state` | Courier state transition with append-only event and outbox record |
| GET | `/v1/shipments/mine` | List the authenticated carrier's or courier's shipments |
| GET | `/v1/admin/partners?status=pending` | List partner applications for an approved Shipping admin |
| GET | `/v1/admin/partners/:uuid/documents` | List private partner document metadata for admin review |
| GET | `/v1/admin/partners/:uuid/documents/:documentUuid/file` | Download a private document for an approved admin |
| POST | `/v1/admin/partners/:uuid/documents/:documentUuid/review` | Accept/reject a document with append-only audit history |
| POST | `/v1/admin/partners/:uuid/review` | Approve, suspend, or deactivate a carrier/courier with an audit event |
| GET | `/v1/tracking/:trackingCode` | Public status timeline without sender/recipient personal data |
| POST | `/v1/courier/shipments/:uuid/location` | Explicitly start/update the assigned courier's live location |
| POST | `/v1/courier/shipments/:uuid/location/stop` | Stop location sharing and clear stored coordinates |
| GET | `/v1/shipping/shipments/:uuid/location` | Read fresh location only for the owning carrier/current courier |
| POST | `/v1/shipping/shipments/:uuid/disputes` | Open a validated dispute as the owning approved carrier/courier |
| GET | `/v1/admin/disputes?status=open` | List disputes for an approved Shipping admin |
| POST | `/v1/admin/disputes/:uuid/review` | Move a dispute through review/resolution with a mandatory note |
| GET | `/v1/shipments/:uuid` | Read a shipment and its event history when assigned to that operator |\n| GET | `/v1/shipping/notifications` | Read the authenticated operator's durable notification inbox and unread count |\n| PATCH | `/v1/shipping/notifications/:uuid/read` | Mark an owned notification as read |

## Security and lifecycle notes

- Passwords use Node.js scrypt with a per-password random salt.
- Session tokens are random opaque values; only an HMAC digest is stored in PostgreSQL.
- Sessions expire after 14 days and are revocable. Operators can list active sessions and revoke another session; the current session cannot be revoked through the remote-session route.
- Authentication endpoints use database-backed per-minute rate counters.
- New partners are pending and cannot create or dispatch shipments until separately reviewed. Required carrier/courier documents must be accepted before approval; driving and vehicle licenses must be unexpired. Document files are private, stored by random server-generated keys, and downloadable only by an approved Shipping admin. Upload grants are rotating single-active upload tokens with a 48-hour expiry. Partner and document review decisions are append-only audited.
- Shipment creation requires an idempotency key; shipment, event, outbox event, and idempotency response are committed atomically.
- Courier assignment locks the shipment and dispatch profile, checks capacity/availability, and commits the assignment, event, and outbox record together.
- Courier status updates are limited to the assigned courier; database transition rules and append-only event history protect the lifecycle.
- Guest quote requests receive a random one-time access token; only its HMAC digest is stored. Customers must retain the token to view offers and accept one.
- Accepting an offer locks the quote request, validates the approved carrier and offer, creates the shipment, records its event, awards the request, declines competing offers, and writes an outbox event in one transaction. Repeating the same acceptance returns the original shipment.
- Tracking codes are generated server-side from cryptographic randomness.
- Courier live location requires explicit in-app action and browser permission, is scoped to the currently assigned courier and owning carrier, is hidden after two minutes, and is cleared on stop or terminal shipment states.
- Dispute creation and admin review are role-scoped and audited; a dedicated browser admin UI remains separate work.\n- Outbox delivery is handled by `npm run worker:outbox`: it claims rows with `SKIP LOCKED`, writes idempotent operator inbox records, retries failures with capped exponential backoff, and moves exhausted events to a dead-letter state. Run it as a separate persistent worker process; it does not send push notifications.
- The API does not expose marketplace, merchant, mobility, or engineering routes.
- No OTP/SMS provider, document object-storage provider (private local persistent directory is used), push provider, marketplace fulfilment bridge, settlement/payment processing, or production deployment is configured yet.

## Verification

`npm run check` checks JavaScript syntax.
`npm run migrate` applies immutable, checksummed Shipping-only SQL migrations.
`npm run test:schema`, `npm run test:privileges`, `npm run test:lifecycle`, and
`npm run test:auth` exercise the dedicated disposable CI database.

A one-time administrator can be bootstrapped with `npm run bootstrap:admin` using the four `SHIPPING_ADMIN_*` environment variables. It refuses to run against a database without 'shipping' in its name and refuses to create a second admin.

The GitHub Actions workflow is the authoritative automated test record. This package is not
production-ready until provider integrations, operational approval tooling, monitoring, backups,
and deployment configuration are reviewed and tested.
