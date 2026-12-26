# R6 backend database hardening

R6 adds PostgreSQL transaction primitives to the R5 database blueprint. It is still a migration package, not a deployed service.

## Apply on staging

1. Create a PostgreSQL database and a restricted migration role.
2. Review and apply `schema.sql` first, then `002_atomic_workflows.sql` in one controlled migration window.
3. Confirm `pgcrypto`, `citext`, and `btree_gist` are available to the migration role.
4. Run the concurrency checks below with two independent database sessions.
5. Do not expose the SQL functions directly to untrusted clients. Call them only through an authenticated API service.

## Atomicity guarantees added

- `accept_mobility_trip`: a conditional row update allows exactly one approved captain to accept a requested/offered trip.
- `assign_shipment_courier` and `assign_order_courier`: only one approved courier can win an unassigned record.
- `accrue_service_commission`: snapshots the currently effective rate and amount once; duplicate calls return the existing ledger row.
- `commission_ledger` rejects update/delete. Corrections require a separately reviewed reversal workflow.
- `idempotency_keys` provides a persistence primitive; API code must bind keys to request hashes and replay stored responses.
- Effective commission periods for a service cannot overlap.

## Required API-layer controls not supplied by SQL alone

Authentication, role and tenant checks, carrier/merchant ownership checks, request validation, idempotency replay logic, rate limiting, private tracking response filtering, payment collection, payouts, refunds, notifications, and live location streaming remain to be implemented. The database functions do not create a running API or client apps.

## Concurrency smoke test

Create one pending trip and two approved captain actors in a staging database. In two separate sessions call `SELECT (accept_mobility_trip('<trip-uuid>','<captain-A-uuid>')).id;` and the equivalent for captain B at nearly the same time. Exactly one call should return the trip; the other should raise `trip_unavailable`. Repeat the same pattern for a shipment and an order. Never run these destructive checks against production data.

## Rollback

Do not blindly reverse financial snapshots. For a staging reset, restore the pre-migration snapshot. For production, use a reviewed forward migration and preserve the audit/ledger history.
