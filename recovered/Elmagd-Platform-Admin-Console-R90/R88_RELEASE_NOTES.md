# R88 Release Notes — 2026-12-26

## Changes
- Corrected release metadata to identify R88 and its matching release-notes file.
- Updated historical regression assertions so R81–R83 behavior tests no longer pin the project manifest to the obsolete R86 release.
- Preserved all R87 application code, migrations, and operational scripts.
- Clarified that PostgreSQL integration remains skipped unless TEST_DATABASE_URL is configured.

## Validation
- Full backend test suite and release checks are required for this package; see R88-QA-RESULT-2026-12-26.md.
- No database was created or modified. No GitHub push or Render deployment was performed.

## Status
Software package only. Not production-approved until real PostgreSQL staging integration and deployment health checks pass.
