# Shared API rate limiting (R65)

Protected routes use atomic fixed-window counters stored in PostgreSQL. The counters are shared across API replicas and reset when their configured window expires. Client addresses are hashed before storage; the raw address is not persisted by this feature.

If PostgreSQL cannot enforce the limit, the protected request fails closed with HTTP 503. Exceeding a configured limit returns HTTP 429 and a `Retry-After` header.

This is an application-level control, not a replacement for reverse-proxy/WAF limits, monitoring, abuse detection, or a deliberately configured trusted-proxy policy. Expired rows are pruned opportunistically; monitor table growth. Apply migration `013_shared_rate_limits.sql` before deploying R65.
