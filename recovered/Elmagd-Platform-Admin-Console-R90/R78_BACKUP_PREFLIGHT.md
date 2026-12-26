# R78 — Backup preflight verification

R78 adds `ops/verify-backup.sh` as a reusable, non-destructive preflight:

1. Requires a regular backup file and a regular SHA-256 sidecar (symlinks are rejected).
2. Verifies the sidecar against the archive before invoking Docker.
3. Uses `pg_restore --list` to confirm the PostgreSQL custom archive can be read without restoring it.
4. Exits non-zero on missing files, checksum mismatch, missing Docker, or archive inspection failure.

The restore procedure now calls this verifier after explicit target confirmation and before stopping the API. This does not replace a restore rehearsal against a disposable staging database or post-restore application checks.

Manual preflight command:

```bash
./ops/verify-backup.sh ./backups/elmagd-example.dump
```
