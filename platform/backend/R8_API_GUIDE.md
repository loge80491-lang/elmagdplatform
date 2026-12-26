# R8 API additions

These routes extend the R7 API. All routes require HTTPS in deployment. Send JSON with `Content-Type: application/json` and a bearer token where indicated.

## Carrier delivery

- `POST /v1/carrier/shipments` — carrier token. Required JSON: `sender`, `recipient`, `pickup`, `destination`; optional `delivery_fee`, `cod_amount`. Returns a generated public tracking code.
- `POST /v1/carrier/shipments/assign` — carrier token. JSON: `shipment_id`, `courier_id`. The courier must be approved. Conditional update prevents a second assignment.
- `GET /v1/carrier/shipments/mine` — carrier token. Lists the authenticated carrier's latest 100 shipments.
- `GET /v1/track/{tracking_code}` — public, intentionally returns only tracking code, state and timestamps.

## Marketplace

- `POST /v1/marketplace/stores` — approved merchant token. JSON: `name`, `category`. Store approval remains an administrative step.
- `POST /v1/marketplace/orders` — customer token. JSON: `store_id`, `items` (1–100 entries), `subtotal`, optional `delivery_fee`. Store must be approved. The current API accepts the submitted monetary totals; production must replace this with server-side catalog price and inventory calculation before taking real orders or payments.
- `POST /v1/marketplace/orders/assign` — merchant token. JSON: `order_id`, `courier_id`. Order must be `ready`, belong to the merchant, and courier must be approved. Conditional update prevents duplicate assignment.
- `GET /v1/marketplace/orders/mine` — customer token. Lists the authenticated customer's latest 100 orders.

## Important operational limits

- This release adds API routes only; it does not deploy a server or provision PostgreSQL.
- Apply `schema.sql`, `002_atomic_workflows.sql`, and `003_api_foundation.sql` in that order before starting the API.
- Partner applications and stores require an admin approval workflow. No public admin-approval endpoint is included.
- Merchant order amounts are currently accepted from the request body. Do not connect checkout, payment collection, or production inventory until authoritative server-side catalog pricing, stock reservation, tax/fee rules and payment reconciliation are implemented.
- Shipment/order assignment is atomic at the SQL UPDATE level, but operational event history and courier status transitions still need their dedicated workflow endpoints.
- Public tracking codes should be treated as bearer-like references; add rate limiting and abuse monitoring at the edge.
