# R81 Release Notes

## Strict backup-presence monitoring

- `ops/audit-backups.sh` now supports `--strict-empty`.
- Default behavior remains backward compatible: an empty backup directory is reported and exits successfully.
- Strict mode exits with status 3 when no `elmagd-*.dump` archives exist, making missing backups visible to scheduled monitoring.
- Existing checksum and PostgreSQL archive verification behavior is unchanged.
- Added tests for strict-mode empty and populated backup directories.

This release does not run migrations, create a database, or deploy services. PostgreSQL integration and real restore tests still require a separate staging database.
