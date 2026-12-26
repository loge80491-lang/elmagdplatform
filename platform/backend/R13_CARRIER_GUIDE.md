# R13 — Carrier shipment reliability

- Shipment creation now requires an idempotency key and runs the shipment insert, audit event, and idempotency response in one database transaction.
- Delivery fee and cash-on-delivery amount are validated as finite non-negative values before persistence.
- Shipment creation and courier assignment are recorded in the operational event history.
- Repeating the same request with the same key returns the original shipment response; reusing a key with a different payload returns a conflict.

Carrier shipment endpoint remains `POST /v1/carrier/shipments`. Send `Idempotency-Key` with 8–200 characters. No new migration is required beyond the existing R9 idempotency and audit migrations.

Validation is static/contract and syntax testing only; no live PostgreSQL concurrency test was run.
