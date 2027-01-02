# R34 — Merchant product management

Adds merchant-owned product listing and update operations:
- `GET /v1/merchant/products/mine` lists products only from the authenticated merchant's stores.
- `POST /v1/marketplace/products/{id}/update` updates name, category, price, available stock, and active/inactive state only for products owned by that merchant.

The merchant portal now lists products and exposes an edit form. The carrier portal now provides datalist suggestions for the carrier's own shipment IDs and approved courier IDs when assigning a shipment. Product changes do not rewrite existing order snapshots.
