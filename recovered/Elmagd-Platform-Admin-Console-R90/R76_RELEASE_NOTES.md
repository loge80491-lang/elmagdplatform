# Elmagd Platform Admin Console — R76

## Backup checksum correctness
- Fixed a release-blocking backup issue: the SHA-256 sidecar previously recorded the temporary filename, which no longer existed after the dump was renamed.
- The sidecar now records the final archive basename while hashing the validated temporary dump bytes.
- The checksum sidecar is published before the final dump, so a visible final dump is not left without its matching sidecar during normal promotion.
- Added a regression test for final-name checksum generation and publication order.

## Verification
- Shell syntax and release checks must pass before packaging.
- PostgreSQL backup/restore integration remains unverified until a staging database is available.
- No migration or deployment is performed by this release.
