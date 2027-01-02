# R53 — Marketplace and carrier end-to-end integration tests

Extends the PostgreSQL HTTP integration suite to verify two full workflows:
- Merchant application approval, store approval, product creation, server-priced multi-item order, idempotent duplicate checkout, stock reservation, customer cancellation, and stock restoration.
- Carrier/courier application approval, admin commission rate setup, idempotent shipment creation, courier assignment, delivery status progression, automatic commission snapshot, and public tracking.

These tests are executed in CI against PostgreSQL 16; they are skipped in this local environment without `TEST_DATABASE_URL`.
