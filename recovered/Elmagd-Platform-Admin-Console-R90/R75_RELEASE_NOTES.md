# Elmagd Platform Admin Console — R75

## Backup and restore hardening
- Backups are written to a temporary file; incomplete dumps are never promoted to the final backup name.
- The PostgreSQL custom-format archive is checked with `pg_restore --list` before the dump and SHA-256 sidecar are promoted.
- Temporary files are cleaned on failure; final names include a process suffix to avoid same-second collisions.
- Restore now requires a checksum sidecar, verifies it, and validates archive readability before stopping the API.
- Restore installs an exit trap that attempts to restart the API if restoration fails after shutdown.

## Verification
- `npm run check`: passed.
- `npm test`: 168 passed, 0 failed, 1 skipped (PostgreSQL integration requires `TEST_DATABASE_URL`).
- `npm run release-check`: passed, including shell syntax and migration inventory checks.
- PostgreSQL backup/restore commands were not executed because no staging PostgreSQL instance is available.
- No migrations were applied and no deployment was performed.
