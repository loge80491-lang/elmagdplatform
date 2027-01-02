# R10 — Authentication hardening

## Changes
- Every authenticated API request now validates the bearer token and then reloads the actor from PostgreSQL. Token role/state claims are not treated as authoritative.
- A suspended, inactive, deleted, or otherwise non-eligible account is denied immediately, including when it still holds an unexpired token.
- Customers must currently be `active`; all partner and admin actor kinds must currently be `approved`.
- Token verification enforces HS256, JWT type, fixed issuer/audience, subject/kind presence, issued-at sanity, expiry, and a maximum one-hour lifetime.
- Registration/application password policy errors are returned as HTTP 400 rather than an internal server error. Login rejects missing identity/password before querying.

## Apply and verify
1. Deploy the API code with Node.js 20+.
2. Keep `JWT_SECRET` private and at least 32 characters; use a strong random secret.
3. Ensure the database has the schema/migrations required by R9. R10 adds no database migration.
4. Restart the API. Existing R9 tokens are no longer accepted because R10 tokens require the issuer and audience claims; users must sign in again.
5. Run `npm test` and `npm run check`.

## Important limits
- The PostgreSQL database was not available in this build environment; no database integration test or live deployment was performed.
- This release does not add rate limiting, email/phone verification, password recovery, MFA, live tracking, payment processing, or client/captain/courier/merchant mobile apps.
- The API must be served behind HTTPS in production. Add edge-level rate limiting and request monitoring before public launch.
