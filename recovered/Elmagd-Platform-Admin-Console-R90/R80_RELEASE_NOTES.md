# R80 Release Notes

- Added `ops/audit-backups.sh` for read-only auditing of all `elmagd-*.dump` files in a backup directory.
- Each archive is passed through the existing checksum and PostgreSQL archive verifier.
- Reports verified/failed/total counts and exits nonzero if any archive is invalid.
- Empty directories are reported clearly and treated as an empty inventory, not as a valid backup.
- Added automated tests for empty inventory, multiple valid archives, missing sidecars, and PostgreSQL archive inspection failures.

No database migration, restore, deployment, or production change is performed by this release. PostgreSQL archive validation still requires Docker with the configured Compose database service.
