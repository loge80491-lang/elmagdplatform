# R64 deployment and database safety

R64 is a software release candidate, not a deployed service. No database was provisioned, contacted, or migrated as part of this build.

## New migration
`backend/013_shared_rate_limits.sql` creates the shared PostgreSQL rate-limit table and expiry index. The migration runner records its checksum and applies it transactionally. Before applying it anywhere, verify the database host, database name, environment, owner, backup, and current migration ledger. Apply to a dedicated staging database first.

## Rate-limit behavior
- Counters are atomic in PostgreSQL and therefore shared by API replicas.
- Client address is hashed with SHA-256 before persistence; forwarded headers are not trusted.
- If PostgreSQL is unavailable, protected requests fail closed with HTTP 503.
- Expired rows are pruned opportunistically; the table should still be monitored for growth.
- This does not replace edge/WAF controls, monitoring, abuse detection, or careful trusted-proxy configuration.

## Still required before production
- Reproducible dependency lockfile (npm registry was unavailable in this build environment).
- Run full PostgreSQL integration tests against a verified disposable staging database.
- Connect the source repository to Render and deploy a staging service.
- Verify TLS settings, backups and restore drills, domain, notification providers, and payment integration.
