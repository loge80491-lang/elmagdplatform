# Elmagd Platform Admin Console — R69

## Changes
- Adds PostgreSQL integration coverage for the shared fixed-window rate limiter.
- Verifies concurrent requests against one client/scope are counted atomically and that the limit resets after its expiry window.
- Retains the R68 environment template, release checks, and migrations through 013.

## Verification status
- Static checks and unit tests are run during local release validation.
- The new PostgreSQL integration assertions require `TEST_DATABASE_URL` and a disposable PostgreSQL database with migrations applied.
- No production database was accessed or migrated.
- No Render service was created and this release is not deployed.
