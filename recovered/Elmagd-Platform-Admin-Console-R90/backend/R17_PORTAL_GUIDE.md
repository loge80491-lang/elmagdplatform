# R17 — Customer and partner service portal

Adds a same-origin `/portal` web interface with login and role-specific workflows for customer, captain, courier, carrier, and merchant accounts. It uses the live API, not localStorage for service records.

New scoped list endpoints:
- `GET /v1/mobility/trips/available` — approved captain only.
- `GET /v1/mobility/trips/mine` — customer or captain, own records only.
- `GET /v1/courier/shipments/mine` and `/v1/courier/orders/mine` — courier's assignments only.
- `GET /v1/merchant/orders/mine` — orders in stores owned by the merchant.

Portal actions include requesting/cancelling trips, captain accept and lifecycle progression, courier delivery progression, carrier shipment creation, and merchant store/product creation and order preparation. Carrier courier assignment and marketplace courier assignment remain available through API operations; the UI does not yet provide approved-partner lookup or payment settlement.

Open `/portal` on the API host. Accounts must already be registered/approved. This is a responsive web portal, not native Android/iOS apps. GPS tracking, notifications, online payment, price quoting, and production operational integration remain unimplemented.
