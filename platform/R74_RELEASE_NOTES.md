# Elmagd Platform Admin Console — R74

## Changes
- Hardened migration connections: remote PostgreSQL targets now require explicit trusted TLS (`PGSSLMODE=require` or `verify-full`).
- TLS certificate validation remains enabled; remote TLS-disabled or unspecified connections are blocked before loading the PostgreSQL driver.
- Local loopback development may continue using `PGSSLMODE=disable`.
- Added regression tests for remote TLS enforcement and local development compatibility.

## Verification
- Automated checks cover the guard before any PostgreSQL driver load or database connection.
- PostgreSQL integration tests remain unexecuted unless `TEST_DATABASE_URL` is configured.
- No migrations were applied and no deployment was performed.
