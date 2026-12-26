# R82 Release Notes

## Backup audit CLI argument hardening

- `ops/audit-backups.sh` now accepts `--strict-empty` either before or after the optional backup directory.
- Backup directory paths containing spaces remain supported.
- Duplicate `--strict-empty`, unknown long options, and multiple directory arguments are rejected with usage guidance and exit code 2.
- Existing behavior is preserved: an empty directory exits 0 by default and exits 3 with `--strict-empty`; invalid backup archives still cause a non-zero audit result.
- Added executable regression tests for argument order, paths containing spaces, invalid arguments, and strict-empty behavior.

## Release status

- Software package only; not deployed.
- No database was created, migrated, restored, or modified.
- PostgreSQL integration tests remain conditional on an explicitly configured `TEST_DATABASE_URL`.
