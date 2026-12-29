# Shipping API route and SQL dependency inventory

Status: source-derived extraction inventory. This file does not alter runtime behavior and is not evidence that an isolated API exists.

## Shipping routes currently embedded in the monolithic server

The following shipping route families are present in `platform/backend/src/server.js`:

- `/v1/shipping/quote-requests` and `/v1/shipping/quote-requests/mine`
- `/v1/carrier/shipping-quote-offers/mine`
- `/v1/carrier/shipping-quote-requests`
- `/v1/carrier/shipments`, `/v1/carrier/shipments/assign`, `/v1/carrier/shipments/mine`
- `/v1/courier/shipments/mine`
- `/v1/courier/dispatch-profile`
- `/v1/carrier/couriers/eligible` and `/v1/carrier/couriers/approved`
- `/v1/shipping/disputes/mine`, `/v1/admin/shipping/disputes`
- `/v1/admin/shipping/settlements`
- `/v1/shipping/notifications`
- partner application/document upload and admin verification routes

These routes are not a separate service: they share the same process, pool, authentication helpers, and global middleware as mobility, marketplace, and engineering routes.

## Current SQL objects observed in server.js

### Shipping-owned candidates (must be recreated in isolated DB)
- `carrier_shipments` → isolated `shipments`
- `shipping_quote_requests`
- `shipping_quote_offers`
- `shipping_delivery_locations`
- `shipping_disputes` and `shipping_dispute_events`
- `shipping_settlements` and `shipping_settlement_events`
- `partner_verification_documents` and `partner_verification_events` (currently shared actor FKs)
- `actor_sessions` (currently shared actor FK)
- `idempotency_keys` (currently shared actor FK)
- shipping rows in `service_events` → isolated `shipment_events`

### Shared dependencies that must not be copied wholesale
- `actors`, `actor_profiles`
- `service_events`
- `commission_ledger`, `service_commission_settings`
- `idempotency_keys`, `actor_sessions`
- `marketplace_orders`, `marketplace_stores`, `marketplace_products`
- `mobility_trips`
- `platform_projects`, `platform_project_quotes`

## Explicit route exclusions for the isolated Shipping API

Do not register or proxy these route families inside the isolated service:
- `/v1/mobility/**`
- `/v1/engineering/**`
- `/v1/marketplace/**`
- `/v1/merchant/**`
- generic `/v1/admin/actors`, `/v1/admin/events`, `/v1/admin/commission-ledger`, `/v1/admin/commission-settings`

Shipping administration must be implemented as a narrow shipping-scoped role and endpoints, not by exposing the monolith's global admin surface.

## Identity and authorization boundary

- Carrier and courier operator accounts are local to Shipping and never reuse monolith password hashes or `actor_sessions`.
- Customer ownership is represented by an issuer-qualified external subject, not a foreign key into another product's `actors` table.
- Every access token is checked against a Shipping-specific issuer, audience, key, expiry, and local operator/session state.
- Administrative bootstrap is a one-time controlled process; no shared admin credential or generic admin token.

## Store fulfilment integration boundary

The courier PWA currently has a marketplace-order workflow. It cannot be carried into the isolated API as a direct SQL dependency.

Replacement contract:
1. Store backend emits a signed event with stable event ID, order ID, issue timestamp, schema version, and fulfilment facts.
2. Shipping verifies HMAC/signature, timestamp tolerance, issuer, and event ID before accepting it.
3. Shipping persists an inbox/idempotency record and creates a Shipping-owned fulfilment task.
4. Courier state changes are emitted as signed callbacks/outbox events.
5. Store validates callbacks and updates its own order state.
6. Neither service receives the other's database URL or credentials.

Until that contract is implemented and contract-tested, store-order delivery is explicitly out of scope for the isolated Shipping runtime; existing monolith behavior remains unchanged.

## Extraction acceptance gates

- [ ] Dedicated Shipping process entry point with no import of monolithic `server.js`.
- [ ] Shipping-only migrations with no FK to any monolith table.
- [ ] Database role has no grants on mobility, marketplace, merchant, or engineering schemas/tables.
- [ ] Negative integration test: cross-product relation queries fail at the DB privilege boundary.
- [ ] Positive tests cover shipment lifecycle, quote award, courier eligibility, document review, sessions, dispute audit, and location consent.
- [ ] Store fulfilment inbox/outbox contract tests pass before store orders are re-enabled.
- [ ] Android staging build points only to the isolated staging URL.
- [ ] Separate persistent private document storage is verified across restart.

No deployment, DNS, production route, payment, COD, OTP provider, or paid resource is enabled by this inventory.
