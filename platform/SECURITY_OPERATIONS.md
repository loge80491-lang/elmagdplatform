# Security and production operations checklist

Before exposing the platform publicly:
- Use HTTPS only and configure a reverse proxy with request size/time limits.
- Keep `.env`, `DATABASE_URL`, `JWT_SECRET`, and admin credentials out of source control and logs.
- Use a unique random `JWT_SECRET` (at least 32 characters; 64+ recommended) and rotate it through a planned session invalidation.
- Restrict PostgreSQL to the private Docker network; create backups and test restores.
- Apply proxy/WAF rate limiting because the API's in-memory limiter is process-local.
- Configure trusted proxy IP handling only for known proxy addresses.
- Add monitoring, structured redacted logs, alerting, and retention policy.
- Verify database role permissions, especially append-only service events and commission ledger functions.
- Test account recovery, email/phone verification, privacy/consent, tax, refunds, settlement, and payment integrations before commercial use.
- Run PostgreSQL integration, concurrency, browser, accessibility, and security tests against a staging environment.
