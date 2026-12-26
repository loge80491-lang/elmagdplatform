# Elmagd service API contract — draft

This is a proposed integration contract, not a running API. All endpoints require HTTPS, authenticated sessions or service credentials, authorization by role and tenant/service scope, request validation, rate limits, and audit events.

## Identity and onboarding
- `POST /v1/auth/register` — customer registration.
- `POST /v1/partners/applications` — captain, courier, carrier-company, or merchant application; starts in `pending`.
- `POST /v1/admin/partners/{actorId}/decision` — approve or reject an application; admin only.
- `GET /v1/me` — current actor and scoped capabilities.

## Mobility
- `POST /v1/mobility/trips` — create a requested trip.
- `GET /v1/mobility/trips/{tripId}` — read only by customer, assigned captain, or authorized admin.
- `POST /v1/mobility/trips/{tripId}/offers` — dispatch offer to eligible captains.
- `POST /v1/mobility/trips/{tripId}/accept` — captain acceptance; database transaction must lock the trip row and update only while `state IN ('requested','offered') AND captain_id IS NULL`. Exactly one acceptance may succeed.
- `POST /v1/mobility/trips/{tripId}/state` — validated state transition with actor authorization.

## Carrier delivery
- `POST /v1/carriers/shipments` — carrier creates a shipment; carrier scope is derived from the authenticated actor, never trusted from a client-supplied owner id.
- `POST /v1/carriers/shipments/{shipmentId}/assign` — assign an approved courier.
- `POST /v1/carriers/shipments/{shipmentId}/events` — pickup, transit, delivery attempt, delivery proof and return events.
- `GET /v1/track/{trackingCode}` — public response must expose only minimum tracking information and must not reveal private contact/address details.

## Marketplace
- `POST /v1/stores` and `POST /v1/stores/{storeId}/products` — merchant-scoped catalog management.
- `GET /v1/stores` and `GET /v1/stores/{storeId}/products` — public active listings.
- `POST /v1/orders` — validate availability and price server-side; never trust client totals.
- `POST /v1/orders/{orderId}/accept` — merchant acceptance.
- `POST /v1/orders/{orderId}/assign-courier` — authorized dispatch.
- `POST /v1/orders/{orderId}/state` — validated fulfillment transition.

## Finance and commission
- `GET /v1/admin/commissions/settings` / `PUT /v1/admin/commissions/settings/{serviceCode}` — admin-only, effective-dated rate per service; no default rate is assumed.
- On a qualifying completed record, calculate commission from the immutable rate snapshot and insert one `commission_ledger` row in the same database transaction. Enforce unique `(service_code, source_record_id)` to prevent duplicate accrual.
- Keep fulfillment state separate from settlement state. A ledger entry is not proof of payment or collection.
- Payment provider integration, refunds, chargebacks, reconciliation and payouts require a separate reviewed implementation.

## Reliability and security requirements
- Use idempotency keys for order creation, trip requests and financial commands.
- Use database transactions and row-level locking for trip acceptance and single-courier assignment.
- Enforce tenant isolation for carriers and merchants; use least-privilege roles and append-only audit events for sensitive actions.
- Encrypt secrets, minimize retained personal data, protect tracking endpoints from enumeration, and define retention/deletion rules.
- Never expose precise live location to parties who are not authorized for the active job.

No endpoint in this document has been deployed or tested against a live server.


## R6 database operations
The PostgreSQL migration `002_atomic_workflows.sql` supplies the atomic primitives used by the future API service:
- `accept_mobility_trip(trip_id, captain_id)`
- `assign_shipment_courier(shipment_id, courier_id)`
- `assign_order_courier(order_id, courier_id)`
- `accrue_service_commission(service_code, record_id)`

These functions are not HTTP endpoints. The API must authenticate the caller, enforce ownership/tenant scope, validate state transitions, and call the functions inside controlled transactions.
