# R12 — Marketplace catalog and server-side order totals

- Merchants can create products only in their own approved stores: `POST /v1/marketplace/products` with `store_id`, `name`, `category`, `price`, `stock`.
- Public store catalog: `GET /v1/marketplace/stores/{store_id}/products`.
- Customer order items now require `product_id` and integer `quantity`; client-supplied subtotal and delivery fee are ignored.
- The API locks selected product rows, validates availability and stock, calculates totals from stored product prices and the store's server-owned delivery fee, snapshots item details, decrements stock, and creates the order in one transaction.
- Marketplace order creation now requires an idempotency key.

Apply `006_marketplace_catalog.sql` after earlier migrations. Existing clients sending arbitrary totals must be updated to send product IDs and quantities. Delivery fee defaults to zero until configured by a trusted administrative workflow. No payment processing, tax, refunds, or live inventory sync is included. Migration and database behavior have not been tested against a live PostgreSQL instance.
