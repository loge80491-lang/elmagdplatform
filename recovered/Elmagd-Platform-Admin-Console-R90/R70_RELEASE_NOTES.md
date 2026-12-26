# R70 Release Notes

## Security and correctness
- Rate-limit client identity now uses the socket peer by default.
- `X-Forwarded-For` is ignored unless `TRUST_PROXY=true` is explicitly configured.
- With trusted proxy mode enabled, the first valid IP in the forwarded chain is used, matching Render’s documented client-IP handling for its Cloudflare/load-balancer proxy chain. Invalid entries are ignored and the socket peer is the fallback.
- The Render Blueprint explicitly sets `TRUST_PROXY=true`; only use this setting behind the trusted Render edge proxy. Do not enable it on a directly exposed server. The local `.env.example` keeps it `false` by default.
- Added unit coverage for opt-in proxy trust, invalid header fallback, and separate keys for separate clients behind the same proxy.

## Verification status
- This release requires local syntax, unit, and release checks before packaging.
- PostgreSQL integration tests still require `TEST_DATABASE_URL`; no production database is configured or migrated by this release.
- Not deployed.
