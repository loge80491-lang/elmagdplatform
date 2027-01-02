# R79 Release Notes

- Strictly validates backup checksum sidecar structure and filename binding.
- Computes SHA-256 over the selected backup file itself.
- Adds regression tests for mismatched sidecar names, multiple entries, altered bytes, and valid checksums.
- No database migrations were applied and no environment was deployed.
