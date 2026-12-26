# R11 — Mobility trip lifecycle

Adds the missing operational trip progression endpoint:
- Customer may cancel only their own trip while `requested` or `offered`.
- Assigned captain may progress only their own trip: `accepted` → `arriving` → `in_progress` → `completed`.
- Invalid role/state transitions return a conflict or validation error.
- Every successful transition appends a `service_events` record.
- Adds indexes for customer/captain history and dispatch status.

Endpoint: `POST /v1/mobility/trips/{trip_id}/status` with JSON `{ "state": "arriving" }` (allowed state depends on role/current state).

No fare is invented or assigned. Commission accrual is not triggered automatically: fare/pricing and commission settings must first be configured and approved. No live GPS tracking, dispatch broadcast, push notifications, or payment collection is included.

Apply `005_mobility_lifecycle.sql` after migrations 002–004. R11 has not been applied to a live database.
