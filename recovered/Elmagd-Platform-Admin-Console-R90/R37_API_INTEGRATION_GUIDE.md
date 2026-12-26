# R37 — End-to-end API integration coverage

Extends the PostgreSQL-backed CI suite to launch the actual Node API against the CI database and verify:
- Customer registration returns a session.
- Login returns a valid token.
- The authenticated `/v1/me` endpoint works.
- Suspending the account in PostgreSQL immediately blocks the still-unexpired token with HTTP 403, proving database-backed authorization is active.

This test runs only when `TEST_DATABASE_URL` is configured. It was not run in this environment because Docker/PostgreSQL are unavailable; CI will run it against the PostgreSQL service.
