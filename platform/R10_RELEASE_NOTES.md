# Elmagd Platform Admin/API — R10

Security-focused incremental release based on R9. R9 is preserved as a separate release.

- Database-backed actor authorization on every authenticated request.
- Immediate invalidation of access after account suspension/deactivation.
- Strict token header, issuer, audience, subject, issue-time and lifetime validation.
- Cleaner registration and login input validation.
- Added security regression tests and deployment notes.

Validation: Node syntax checks and automated unit/contract tests. No live PostgreSQL, production hosting, or external service integration was available; do not treat this ZIP as deployed or production-ready.
