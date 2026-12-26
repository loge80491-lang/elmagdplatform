# Elmagd Platform R64

- Replaced process-local rate-limit counters with atomic PostgreSQL-backed fixed windows shared across API replicas.
- Hashes client network addresses before storage; raw IP addresses are not persisted by the limiter.
- Fails closed with HTTP 503 when the rate-limit store is unavailable.
- Added migration `013_shared_rate_limits.sql` and registered it in the migration runner and release gate.
- Added unit coverage for shared atomic upserts, hashed client keys, 429 responses, and fail-closed behavior.
- Preserved all R63 modules and migration history.
- Not deployed; migration 013 has not been applied to any database.
