# R90 — Staging Preparation (Draft Only)

## Current Render blueprint scope
- `render.staging.yaml` defines one isolated Render web service for the staging API only.
- It does **not** define or create a PostgreSQL resource. The service declares `DATABASE_URL` as a manual environment variable (`sync: false`).
- A dedicated disposable staging PostgreSQL database must be provisioned separately and its connection string supplied to the staging service. Never use a production or shared customer database.
- `JWT_SECRET` is generated independently for the staging service; PostgreSQL TLS is required.
- Automatic deployment is disabled in the blueprint.
- The production `render.yaml` is unchanged and does not provision a database.

## Provisioning gate
No Render service or database has been created. The first Render blueprint planning attempt was rejected with `need_payment_info`; no infrastructure changes were applied. Do not retry resource creation or attempt to bypass the workspace billing gate. Any future provisioning may incur charges or be subject to free-tier limits and requires explicit review and approval first. Free PostgreSQL is temporary and suitable only for disposable validation, not durable production data.

## Captain document feature gate
- `CAPTAIN_DOCUMENTS_ENABLED` remains `0` in staging by default.
- Captain document API routes return `503 captain_documents_not_configured` unless the runtime flag is explicitly enabled, the private storage configuration passes validation, and `public.partner_documents` exists.
- Enable the runtime flag only after provisioning and verifying the private object store, applying migration 020 with its explicit migration gate, and confirming bucket access is private. Do not enable it as part of general staging setup.

## Validation still required
1. Provision only isolated staging resources after the billing/hosting gate is resolved and the plan is explicitly approved.
2. Confirm the staging service references only the dedicated disposable staging database, never production.
3. Set `TEST_DATABASE_URL` only to that disposable database in the test environment.
4. Run the full PostgreSQL integration suite and migration checks against staging.
5. Verify rollback behavior and `/health/ready` after migration.
6. Keep production approval blocked until these checks pass and security review is complete.
