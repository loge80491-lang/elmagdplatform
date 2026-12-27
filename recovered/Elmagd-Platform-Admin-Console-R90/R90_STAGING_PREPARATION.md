# R90 — Staging Preparation (Draft Only)

- `render.staging.yaml` defines a separate staging API and a dedicated staging PostgreSQL database.
- The staging API receives only the staging database connection string from the named staging database resource.
- `JWT_SECRET` is generated independently for the staging service; PostgreSQL TLS is required.
- Automatic deployment is disabled in the draft blueprint.
- The production `render.yaml` is unchanged and does not provision a database.

## Provisioning gate
No Render service or database has been created. Importing/applying this blueprint would create resources and may incur charges or free-tier limits; do not do so until the user explicitly authorizes the staging setup. Free PostgreSQL is temporary and is suitable only for disposable validation, not durable production data.

## Captain document feature gate
- `CAPTAIN_DOCUMENTS_ENABLED` remains `0` in staging by default.
- Captain document API routes return `503 captain_documents_not_configured` unless the runtime flag is explicitly enabled, the private storage configuration passes validation, and `public.partner_documents` exists.
- Enable the runtime flag only after provisioning and verifying the private object store, applying migration 020 with its explicit migration gate, and confirming bucket access is private. Do not enable it as part of general staging setup.

## Validation still required
1. Provision only the isolated staging resources after approval.
2. Confirm the staging service references the staging database, never production.
3. Set `TEST_DATABASE_URL` only to the disposable staging database in the test environment.
4. Run the full PostgreSQL integration suite and migration checks against staging.
5. Verify rollback behavior and `/health/ready` after migration.
6. Keep production approval blocked until these checks pass and security review is complete.
