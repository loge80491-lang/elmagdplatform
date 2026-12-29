# Shipping data ownership and extraction matrix

Status: source-backed inventory for the Shipping isolation work. This is not a migration and does not change runtime behavior.

## Current schema coupling found in source

| Current object | Shipping use | Current coupling | Required isolated design |
|---|---|---|---|
| `actors` | carrier, courier, customer and admin identities | Shared enum includes customer/captain/courier/carrier/merchant/admin; shipping rows FK to this table; shared password hash and approval state | Shipping-owned actor/partner identities for operators. Customer identity must be separate or exchanged as short-lived audience-restricted assertion. No shared password hashes. |
| `carrier_shipments` | shipment lifecycle | Customer/carrier/courier IDs FK to shared actors; core schema shares it with global actor model | Recreate as Shipping-owned `shipments` with shipping-local operator IDs and external customer subject reference where needed. |
| `service_events` | shipment audit | Shared event stream also records mobility and marketplace; service_code is a discriminator, not a database boundary | Shipping-only `shipment_events`; no shared service_events table. |
| `commission_ledger` | carrier delivery commission snapshots | Shared ledger and SQL function also handle mobility and marketplace; settlement table FK points to it | Shipping-owned immutable commission snapshot and manual settlement tables, only after commercial rules are approved. |
| `service_commission_settings` | carrier_delivery rate | Shared configuration for mobility, carrier_delivery and marketplace | Shipping-owned rate config only if the approved policy requires it. |
| `idempotency_keys` | operator request deduplication | FK to shared actors | Shipping-owned idempotency table keyed by shipping actor. |
| `api_rate_limits` | API throttling | Shared rate-limit namespace/table | Dedicated shipping rate-limit table or isolated cache. |
| `actor_sessions` | carrier/courier device sessions | FK to shared actors | Shipping-owned operator sessions with separate JWT issuer/audience/secret. |
| `auth_verification_challenges` | OTP groundwork | FK to shared actors; current code is not yet a live OTP endpoint/provider | Shipping-owned challenges; no delivery until provider approved. |
| `partner_verification_documents`, `partner_verification_events` | carrier/courier document review | FK to shared actors | Shipping-owned partner and document tables; persistent private volume. |
| `shipping_quote_requests`, `shipping_quote_offers` | multi-carrier price competition | Quote request FK to shared actors; offers FK to shared actors; shipment FK to shared carrier_shipments | Recreate with local carrier/customer IDs and local shipment references. |
| `shipping_delivery_locations` | opt-in courier location | FK to shared carrier_shipments and shared actors | Shipping-only location snapshots keyed to shipping shipment and courier. |
| `shipping_disputes`, `shipping_dispute_events` | claims and admin review | FK to shared carrier_shipments and actors | Shipping-owned dispute graph and append-only history. |
| `shipping_settlements`, `shipping_settlement_events` | manual carrier settlement register | FK to shared commission_ledger, carrier_shipments and actors | Shipping-owned settlement ledger; no transfer or COD handling implied. |
| `marketplace_orders` | courier can deliver store orders | Existing shared SQL function assigns courier directly on marketplace_orders; PWA calls marketplace order routes | Replace with signed, timestamped, replay-protected order-fulfilment events and status callbacks. No direct database access. |

## Concrete blockers to a safe split

1. The baseline schema creates shared `actors`, `carrier_shipments`, `service_events`, `commission_ledger`, `service_commission_settings`, `mobility_trips`, `marketplace_orders` and `marketplace_stores` together.
2. Migration `002_atomic_workflows.sql` creates functions that directly update mobility trips, shipping shipments and marketplace orders, and writes all three to shared `service_events`. It also creates commission accrual logic across all three products.
3. Shipping migrations `014–022` add shipping-specific tables, but their foreign keys point back to shared `actors`, `carrier_shipments` and `commission_ledger`. They are not independently applicable as a shipping-only migration chain.
4. Shipping API code and courier UI include marketplace order workflows. These must be replaced with a signed integration contract before removing direct cross-product database access.
5. Some platform-wide administration/auth flows may currently assume shared actors. A shipping-only admin identity and controlled bootstrap/recovery process are needed.

## Extraction order

1. Inventory every shipping route's SQL statements and referenced tables/functions; classify each as shipping-owned or external integration.
2. Build a shipping-only schema with local UUID identities, role grants, shipment lifecycle, quote competition, document verification, sessions, disputes, event history, rate limits, and (if approved) financial snapshots.
3. Replace all shared foreign keys with shipping-local FKs or immutable external subject IDs. Keep external IDs namespaced by issuer.
4. Reimplement shipping-only transactional functions; do not import `002_atomic_workflows.sql` wholesale.
5. Replace marketplace direct queries with signed integration endpoints and idempotent inbox/outbox records.
6. Run an isolated CI database containing only the shipping schema. Include a negative privilege test that proves the shipping DB role cannot see any mobility, marketplace, or project table.
7. Only after all route and integration tests pass, create a separate staging service/database and point a staging Android build to it.

## Release gates

- No shared DB URL, password hash, JWT signing secret, session table, or event stream with Smart Transport.
- No direct SQL query to mobility, marketplace, or project tables from Shipping API.
- Every external identity is issuer-qualified and audience-restricted.
- Every store-order callback is signed, timestamped, idempotent and replay-protected.
- Private partner documents survive container restarts and are never publicly addressable.
- All shipping roles pass positive ownership tests and negative cross-product access tests.
- Production DNS, WordPress entry points, payments, COD, OTP and push remain disabled until their separate approvals and acceptance tests.
