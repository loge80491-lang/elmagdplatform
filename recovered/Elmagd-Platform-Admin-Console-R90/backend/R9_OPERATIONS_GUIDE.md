# R9 operations, approvals and audit trail

R9 adds explicit state transitions and owner-scoped event history. It does not deploy infrastructure.

## Migration
Apply in order: `schema.sql`, `002_atomic_workflows.sql`, `003_api_foundation.sql`, `004_operations_and_audit.sql`.

## Admin bootstrap (manual, privileged database session only)
Create an admin identity through a trusted operator process; never expose an unauthenticated admin registration endpoint. Example promotion of an existing, verified account:

```sql
UPDATE actors SET kind='admin', state='approved'
WHERE id = '<verified-actor-uuid>';
```

Then log in normally. Admin endpoints:
- `POST /v1/admin/actors/{id}/approve` approves a pending captain, courier, carrier or merchant.
- `POST /v1/admin/marketplace/stores/{id}/approve` approves a pending store.

## Operational transitions
- Merchant: `placed -> confirmed -> preparing -> ready`; may cancel from placed/confirmed/preparing.
- Assigned courier: `assigned -> picked_up -> in_transit -> delivered`.
- Carrier operator: may mark an owned active shipment `failed` or `returned`.
- Courier on a carrier shipment: `assigned -> picked_up -> in_transit -> delivered`; failed from in_transit; returned from delivered.
- Marketplace order state constraint is extended in migration R9 to include `picked_up` and `in_transit`.
- Event history: `GET /v1/{mobility/trips|carrier/shipments|marketplace/orders}/{id}/events`, scoped to involved customer/captain, carrier/courier, or customer/merchant/courier.

Every accepted transition inserts an event. Invalid transitions return HTTP 409. Events must be append-only at the database permission level: grant the API database role SELECT/INSERT, not UPDATE/DELETE, on `service_events`.

## Remaining production requirements
- Deploy behind HTTPS and a rate-limiting reverse proxy.
- Configure a least-privilege PostgreSQL role and managed backups.
- Add automated integration tests against a disposable PostgreSQL database; current tests are static contract/security tests only.
- Add catalog pricing/stock reservation before marketplace payments.
- Add verified phone/email flows, account recovery, admin MFA, privacy retention, notification delivery and payment provider reconciliation.
- Never treat public tracking code as proof of identity. Rate-limit tracking requests.
