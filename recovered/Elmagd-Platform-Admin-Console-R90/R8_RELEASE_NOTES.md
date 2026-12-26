# Elmagd Platform Admin Console — R8

R8 extends the R7 backend API with carrier shipment creation and assignment, merchant store creation, marketplace order creation and assignment, plus authenticated list endpoints for a carrier's shipments and a customer's orders.

## Validation performed

- `node --check backend/src/server.js`
- `node --check backend/src/security.js`
- `node --test backend/tests/*.test.js`
- ZIP archive integrity check

## Not production-ready yet

No PostgreSQL instance was provisioned or migrated, no API process was deployed, and no live client/captain/courier app was connected. Marketplace totals are accepted from the caller in this version and must be replaced with server-side catalog pricing and inventory checks before real commerce or payment. Admin approval, courier status transitions, event history, notifications, payment and settlement remain future work.
