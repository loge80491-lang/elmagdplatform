# R67 Release Notes

## PostgreSQL integration harness correction
- Moved test-admin creation and login ahead of partner-application approval calls.
- Reused the single authenticated admin session for all partner approvals in the integration scenario.
- Added a regression assertion that the admin session is established before the first partner approval.
- Preserved the R66 API, migrations, and all earlier release layers.

## Verification
- JavaScript syntax checks and automated tests are run as part of this package build.
- PostgreSQL integration remains conditional on `TEST_DATABASE_URL`; this environment has no local PostgreSQL client/server or Docker, so a live database run is not claimed.
- No migration was applied and no deployment was performed.
