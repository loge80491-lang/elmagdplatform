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

A successful local plan is not evidence that SQL has been applied. A successful syntax/unit-test run is not a substitute for PostgreSQL integration tests against a disposable database.
