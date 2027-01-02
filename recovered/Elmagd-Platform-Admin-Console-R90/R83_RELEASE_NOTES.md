# R83 Release Notes

## Backup verifier: same-bytes validation

- `ops/verify-backup.sh` now copies the selected dump into a private temporary snapshot before checksum verification.
- SHA-256 is calculated from that snapshot, and `pg_restore --list` receives the exact same snapshot bytes.
- The temporary snapshot is removed on normal exit and on handled failures through an EXIT trap.
- This closes the gap where the source archive could change after its checksum passed but before PostgreSQL archive inspection read it.
- Added regression tests that mutate the original source during the mocked Docker inspection and confirm PostgreSQL receives the previously verified bytes; checksum mismatch is still rejected before Docker runs.

## Release status

- Software package only; not deployed.
- No database was created, migrated, restored, or modified.
- PostgreSQL integration tests remain conditional on an explicitly configured `TEST_DATABASE_URL`.
