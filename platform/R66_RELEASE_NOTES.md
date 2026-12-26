# R66 Release Notes

## Fixes
- Corrected PostgreSQL integration test helper declaration order. The HTTP integration flow now declares `request` and `applyPartner` before their first use, avoiding JavaScript temporal-dead-zone failures.
- Added an assertion that the PostgreSQL migration ledger includes `013_shared_rate_limits.sql`.
- Added static regression tests to prevent the helper-order and migration-coverage defects from returning.
- Updated release metadata and release assertions to R66.

## Verification
- `npm run check`: PASS
- `npm test`: 144 passed, 0 failed, 1 skipped
- `npm run release-check`: PASS
- PostgreSQL integration execution remains skipped locally because `TEST_DATABASE_URL` is not configured.

## Deployment status
Not deployed. No production or staging database was contacted, and no migrations were applied.
