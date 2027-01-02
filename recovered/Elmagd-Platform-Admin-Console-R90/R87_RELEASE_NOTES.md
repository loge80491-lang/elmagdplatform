# R87 Release Notes

## Scope
R87 is a software-only continuation of R86. All earlier release archives remain preserved.

## Migration runner hardening
- Added a five-second PostgreSQL connection acquisition timeout to prevent an indefinite wait during migration startup.
- Moved client acquisition inside the protected cleanup scope.
- The connection pool is now closed in the `finally` path even if acquiring a client fails.
- Advisory unlock and client release are guarded when no client was acquired.
- Added three regression tests for timeout, cleanup, and guarded release behavior.

## Verification
- Automated tests: 206 total; 205 passed, 0 failed, 1 skipped (real PostgreSQL integration is skipped because `TEST_DATABASE_URL` is not configured).
- JavaScript syntax checks: passed.
- Release checks: passed.
- Read-only migration plan: 13 ordered SQL files listed with SHA-256 checksums; no database connection opened.
- ZIP integrity and SHA-256 recorded in the accompanying release artifact.

## Release boundary
Software package only. No PostgreSQL database was created, connected, migrated, modified, or restored. No GitHub push, Render service creation, or deployment was performed. Production approval remains blocked pending verified staging PostgreSQL integration tests and deployment checks.
