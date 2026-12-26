# Elmagd Platform Admin Console — R72

## Changes
- Added a read-only migration planning command: `npm run migrate:plan`.
- The plan lists migration order and SHA-256 checksums without requiring database credentials or opening a database connection.
- Refactored the migration runner for clearer sequencing while preserving advisory locking, per-migration transactions, and applied-checksum verification.
- Added migration operations guidance covering target verification, backups, plan review, and the distinction between planning and applying.

## Verification
- JavaScript syntax checks, automated tests, and release checks are run for this package.
- PostgreSQL integration tests require `TEST_DATABASE_URL`; they are not considered passed when the variable is absent.
- No database migration was applied and no deployment was performed as part of this release.
