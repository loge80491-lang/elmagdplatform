# R36 — PostgreSQL-backed CI validation

The CI workflow now provisions a PostgreSQL 16 service, installs API dependencies, applies schema and migrations 002–007, runs syntax/contract/security tests plus optional PostgreSQL integration tests, and builds the Docker image.

Integration tests verify:
- The migration ledger and critical tables/functions exist after applying migrations.
- The atomic trip acceptance function permits only one captain.
- Commission accrual creates one ledger row on repeated calls and the ledger immutability trigger rejects updates.

Locally, integration tests are skipped unless `TEST_DATABASE_URL` is set. This build environment does not have Docker or PostgreSQL installed, so these database tests are prepared for CI but have not been executed here. A successful CI run is still required before production deployment.
