# Shipping isolation architecture — release gate

Status: architecture preparation only. This document does not create infrastructure, migrate data, change production, or enable a deployment.

## Why the current deployment files cannot be reused

The current `render.yaml`, `platform/render.yaml`, Dockerfile, and Compose stack launch the general platform API. The migration runner applies `schema.sql` plus migrations `002–022`, which include mobility, marketplace, project, shared identity, and shipping structures. The current courier PWA also calls marketplace order routes for store deliveries. Therefore, pointing the existing Render or Compose deployment at a separate database would not create a functioning or isolated shipping product.

## Target boundary

Create a separate Shipping API, database, document volume, secrets, and release pipeline. Keep the existing general platform deployment unchanged.

### Shipping-owned data

The isolated database should own only:
- Shipping actor identities and role grants for carrier/courier operations.
- Carrier and courier applications, verification status, and private document metadata.
- Shipments, shipment events, tracking tokens, assignments, dispatch profiles, and consent-based delivery locations.
- Shipping quote requests/offers and their expiry state.
- Shipping disputes and append-only dispute events.
- Shipping commission snapshots and manual settlement records, only after an approved commercial policy.
- Shipping device sessions, rate-limit counters, idempotency keys, and notification delivery state.

Do not copy or migrate mobility trips, driver records, trip locations, marketplace catalog/order tables, project records, or their secrets into the shipping database.

### Identity and customer boundary

- Give the Shipping API its own JWT issuer/audience and signing secret.
- Carrier/courier credentials and sessions belong only to Shipping API.
- For a customer arriving from the platform, accept a short-lived, audience-restricted identity assertion from a trusted platform identity boundary, or establish a separate shipping customer account. Do not query the platform actors table directly and do not reuse its password hashes.
- Every API route must enforce shipping role, shipment participation, and object ownership in the Shipping database.

### Store-order integration

The current courier experience includes store-order delivery. Preserve this capability through a narrow integration contract rather than a shared database:
1. The store/platform emits a signed, timestamped order-fulfilment event with an idempotency key and only the minimum delivery fields.
2. Shipping verifies signature, timestamp and replay protection, then creates a shipping task in its own database.
3. Shipping sends status callbacks/events to a dedicated platform endpoint using a separate signing secret and idempotent event IDs.
4. Neither side receives direct SQL access to the other's database. Do not expose catalog, payment, customer-account, or unrelated order data to couriers.
5. Define cancellation, address correction, failed delivery, return, COD responsibility, and reconciliation semantics before enabling the integration.

## Deployment topology

- One independently deployable Shipping API service.
- One dedicated PostgreSQL database with a shipping-only migration chain.
- One private, persistent document volume mounted outside the web root. Set `PRIVATE_DOCUMENTS_DIR` to that mount; do not use ephemeral container storage.
- Separate secrets for `JWT_SECRET`, database credentials, document encryption/signing where applicable, OTP provider, push provider, and platform integration signatures.
- HTTPS only; require verified database TLS for remote PostgreSQL.
- Independent backups, restore drills, logs, health checks, rate limits, monitoring, retention rules, and incident response.
- A staging hostname and Android staging URL must be separate from the production WordPress domain.

## Migration approach

1. Extract shipping routes into a dedicated server entry point; do not start by copying the existing general `server.js`.
2. Extract shared security utilities only after checking they have no hidden dependencies on other product tables or routes.
3. Create shipping-owned SQL migrations from a reviewed table/foreign-key inventory. Replace cross-product foreign keys with stable external subject IDs and signed integration references where appropriate.
4. Replace direct marketplace-order SQL/API dependencies with the signed order-fulfilment contract above.
5. Add role/ownership tests for every route and a negative test proving the Shipping API cannot read mobility, marketplace, or project tables.
6. Add an isolated CI PostgreSQL job that creates only the shipping schema and runs only shipping migrations and tests.
7. Deploy to a disposable staging database and private document volume; test backup/restore, document access, OTP delivery, notifications, and all roles.
8. Point a staging Android build at the staging hostname; perform physical-device acceptance before producing a signed release.
9. Only after separate approval, plan production migration, domain, DNS, and WordPress entry points.

## Required runtime configuration

Minimum:
- `DATABASE_URL`: dedicated shipping PostgreSQL URL only.
- `JWT_SECRET`: independently generated random secret, at least 32 characters.
- `PGSSLMODE`: `require` or `verify-full` according to the database provider's verified TLS configuration.
- `MIGRATION_CONFIRM_HOST`, `MIGRATION_CONFIRM_PORT`, `MIGRATION_CONFIRM_DATABASE`: exact destination identity for the shipping migration runner.
- `PRIVATE_DOCUMENTS_DIR`: persistent private mount outside the public web root.
- `PORT`: assigned by the hosting platform.
- OTP and push provider credentials: absent until provider selection and explicit approval.
- Platform order-integration signing secrets: absent until the contract is approved.

Never place credentials in Git, APK assets, client-side JavaScript, or public build artifacts.

## Explicit no-go conditions

Do not deploy the current general platform API as a substitute for Shipping API. Do not point the current migration runner at a proposed shipping database. Do not share Smart Transport credentials or data. Do not enable store-order integration until its signed contract and COD responsibility are agreed. Do not claim OTP, push, document persistence, or Android release readiness until each has been configured and tested in the isolated staging environment.

This file is an architecture/release gate, not evidence that the isolation has been implemented.
