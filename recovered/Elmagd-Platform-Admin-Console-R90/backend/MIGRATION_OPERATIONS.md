# Database migration operations

## Inspect the sequence without connecting

Run from `backend/`:

```bash
npm run migrate:plan
```

This prints the ordered SQL migration files and their SHA-256 checksums. It does not require `DATABASE_URL`, open a database connection, or modify data.

## Apply migrations

The migration runner additionally requires `MIGRATION_CONFIRM_HOST`, `MIGRATION_CONFIRM_PORT`, and `MIGRATION_CONFIRM_DATABASE`; all three must exactly match the host, port, and database name parsed from `DATABASE_URL`. This is an explicit destination guard, not a substitute for reviewing the target.

Only run `npm run migrate` after verifying all of the following:

1. `DATABASE_URL` points to the intended, dedicated staging database (or an explicitly approved production target), and all three confirmation variables match its host, port, and database name exactly.
2. A current, restorable database backup exists.
3. The database identity and environment have been independently checked.
4. The migration plan and checksums have been reviewed.

The migration runner uses a PostgreSQL advisory lock, applies each migration transactionally, and refuses to silently accept a changed checksum for a migration already recorded as applied.

## Captain document storage migration (020)

`020_captain_documents.sql` is excluded from the normal migration sequence and from the default read-only migration plan. It creates private document metadata that must not be enabled before the private object-storage service is provisioned and verified.

Only after storage provisioning, access controls, private bucket policy, upload constraints, and object verification have been checked, an operator may explicitly include migration 020 by setting both:

- `ENABLE_CAPTAIN_DOCUMENT_MIGRATION=1`
- `CAPTAIN_DOCUMENT_STORAGE_READY=YES`

The second value is an explicit operator attestation; it does not provision or validate storage by itself. Without both conditions, migration 020 is not included. The normal mobility integration test intentionally continues to run without migration 020.

A successful local plan is not evidence that SQL has been applied. A successful syntax/unit-test run is not a substitute for PostgreSQL integration tests against a disposable database.
