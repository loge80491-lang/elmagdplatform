# Elmagd Platform Admin Console — R73

## Changes
- Added a mandatory migration destination confirmation guard. Before loading the PostgreSQL driver or opening a connection, the runner compares `MIGRATION_CONFIRM_HOST`, `MIGRATION_CONFIRM_PORT`, and `MIGRATION_CONFIRM_DATABASE` with the host, port, and database parsed from `DATABASE_URL`.
- Updated CI and Docker Compose to provide explicit, environment-specific confirmations.
- Documented the guard and added regression tests for missing and mismatched destination confirmations.

## Verification
- Automated checks and release checks are run against the packaged source.
- PostgreSQL integration tests require `TEST_DATABASE_URL`; absence of that variable means the database integration suite is skipped, not passed.
- No user database migration or deployment is performed by this release.
