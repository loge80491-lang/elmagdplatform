# R71 Release Notes

## Security correction
- R70 enabled `X-Forwarded-For` parsing based on an assumed ingress behavior. A forwarded header can contain client-supplied values unless the complete proxy chain is verified and constrained.
- R71 therefore uses only the TCP peer address for rate-limit keys and ignores forwarded client-IP headers entirely.
- The Render Blueprint no longer enables forwarded-header trust. No unverified client-IP header is used for security decisions.

## Known limitation
- Behind a shared reverse proxy, the TCP peer address may be shared by many users. They can therefore share a rate-limit bucket. This is a conservative anti-spoofing fallback, not the final per-client ingress design.
- A provider-specific client-IP mechanism can be enabled only after verifying the actual deployed ingress path, preventing direct-origin bypass, and testing spoofed headers end-to-end in staging.

## Verification
- Local syntax, unit, and release checks are required before packaging.
- PostgreSQL integration still requires a dedicated `TEST_DATABASE_URL`.
- No database migration or deployment is performed by this release.
- Production status remains `not_deployed`.
