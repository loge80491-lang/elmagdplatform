# R22 — Partner review and account controls

Adds admin-only rejection endpoints for pending partner applications and pending stores. A reason of 3–500 characters is required and recorded in the operational event payload. Rejected records are retained with state `inactive`; no data is deleted.

Adds an admin-only account state endpoint for non-admin accounts: `POST /v1/admin/actors/{id}/state` with one of `approved`, `active`, `suspended`, or `inactive`. Changes are audited. R10 database-backed authorization makes suspended/inactive actors lose access on their next request.

The live admin page now offers approve/reject controls for pending partner and store queues. This does not create public admin signup or permit an admin to change another admin's state.
