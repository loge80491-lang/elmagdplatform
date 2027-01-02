# R79 — Strict backup checksum sidecar validation

R79 hardens `ops/verify-backup.sh` against misleading or ambiguous checksum sidecars:

- Requires exactly one checksum entry.
- Requires a 64-character hexadecimal SHA-256 digest.
- Requires the sidecar filename to match the selected backup's basename exactly.
- Hashes the selected backup bytes directly, rather than trusting a filename embedded in the sidecar as the file to verify.
- Rejects malformed, multi-entry, mismatched-name, and altered-content cases before invoking Docker or PostgreSQL archive inspection.

The existing non-destructive `pg_restore --list` check remains in place. This is still not a substitute for a real restore rehearsal against a disposable PostgreSQL staging database.
