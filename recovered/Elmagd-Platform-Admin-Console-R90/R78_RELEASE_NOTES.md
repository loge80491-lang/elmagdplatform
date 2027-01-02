# R78 Release Notes

- Added reusable, non-destructive backup preflight verification.
- Rejects missing or symlinked archive/sidecar files and checksum mismatches.
- Validates PostgreSQL custom archive readability with `pg_restore --list` before restore shutdown.
- Added automated shell-level tests using a stub Docker executable.
- No migrations were applied and no environment was deployed.
