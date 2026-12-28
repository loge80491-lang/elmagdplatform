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
- Set `PORT` if the runtime does not provide it

The migration runner requires explicit `MIGRATION_CONFIRM_DATABASE` and checks the connected
database identity. The database name must include "shipping". Never point it at the shared
platform database.

## Current endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/healthz` | Database/schema readiness |
| POST | `/v1/auth/register` | Register a carrier or courier; starts as pending |
| POST | `/v1/auth/login` | Password login by E.164 phone or email |
| GET | `/v1/auth/me` | Read the authenticated operator |
| POST | `/v1/auth/logout` | Revoke the current session |\n| GET | `/v1/auth/sessions` | List active sessions for the authenticated operator |\n| POST | `/v1/auth/sessions/:uuid/revoke` | Revoke another active session owned by the authenticated operator |
| POST | `/v1/shipments` | Create a shipment as an approved carrier |
| GET/PATCH | `/v1/courier/dispatch-profile` | Read/update courier availability, service zones, and capacity |
| GET | `/v1/carrier/couriers/eligible` | Find approved available couriers matching pickup/destination zones and capacity |
| POST | `/v1/customer/quote-requests` | Create a guest customer quote request and receive a one-time access token |\n| GET | `/v1/customer/quote-requests/:uuid/offers` | Retrieve offers using the private customer access token |\n| POST | `/v1/customer/quote-requests/:uuid/accept` | Atomically accept one offer and create its shipment |\n| GET | `/v1/carrier/shipping-quote-requests` | List open, unexpired quote requests not yet offered on by this carrier |
| GET | `/v1/carrier/shipping-quote-offers/mine` | List this carrier's submitted quote offers |
| POST | `/v1/shipping/quote-requests/:uuid/offers` | Submit one quote offer per carrier/request |
| POST | `/v1/shipments/:uuid/assign` | Atomically assign an available, approved courier as the owning carrier |
| POST | `/v1/shipments/:uuid/state` | Courier state transition with append-only event and outbox record |
| GET | `/v1/shipments/mine` | List the authenticated carrier's or courier's shipments |
| GET | `/v1/admin/partners?status=pending` | List partner applications for an approved Shipping admin |
| POST | `/v1/admin/partners/:uuid/review` | Approve, suspend, or deactivate a carrier/courier with an audit event |
| GET | `/v1/tracking/:trackingCode` | Public status timeline without sender/recipient personal data |
| GET | `/v1/shipments/:uuid` | Read a shipment and its event history when assigned to that operator |

## Security and lifecycle notes

- Passwords use Node.js scrypt with a per-password random salt.
- Session tokens are random opaque values; only an HMAC digest is stored in PostgreSQL.
- Sessions expire after 14 days and are revocable. Operators can list active sessions and revoke another session; the current session cannot be revoked through the remote-session route.
- Authentication endpoints use database-backed per-minute rate counters.
- New partners are pending and cannot create or dispatch shipments until separately reviewed. Review decisions are append-only audited.
- Shipment creation requires an idempotency key; shipment, event, outbox event, and idempotency response are committed atomically.
- Courier assignment locks the shipment and dispatch profile, checks capacity/availability, and commits the assignment, event, and outbox record together.
- Courier status updates are limited to the assigned courier; database transition rules and append-only event history protect the lifecycle.
- Guest quote requests receive a random one-time access token; only its HMAC digest is stored. Customers must retain the token to view offers and accept one.\n- Accepting an offer locks the quote request, validates the approved carrier and offer, creates the shipment, records its event, awards the request, declines competing offers, and writes an outbox event in one transaction. Repeating the same acceptance returns the original shipment.\n- Tracking codes are generated server-side from cryptographic randomness.
- The API does not expose marketplace, merchant, mobility, or engineering routes.
- No OTP/SMS provider, document object-storage provider, push provider, courier live-location endpoint,
  settlement/payment processing, or production deployment is configured yet.

## Verification

`npm run check` checks JavaScript syntax.
`npm run migrate` applies immutable, checksummed Shipping-only SQL migrations.
`npm run test:schema`, `npm run test:privileges`, `npm run test:lifecycle`, and
`npm run test:auth` exercise the dedicated disposable CI database.

A one-time administrator can be bootstrapped with `npm run bootstrap:admin` using the four `SHIPPING_ADMIN_*` environment variables. It refuses to run against a database without 'shipping' in its name and refuses to create a second admin.

The GitHub Actions workflow is the authoritative automated test record. This package is not
production-ready until provider integrations, operational approval tooling, monitoring, backups,
and deployment configuration are reviewed and tested.
