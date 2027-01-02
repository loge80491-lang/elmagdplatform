# R57 — Safe API error responses and request correlation

Every request now receives an `X-Request-ID` response header. Unhandled errors are logged with request ID, status, and database error code only (not raw SQL messages or submitted values). Database constraint/permission errors map to stable generic API errors rather than leaking table, column, or constraint details. Unexpected 500 responses return `internal_error` plus the request ID for support diagnostics.

Known application validation errors with explicit HTTP status continue returning their authored safe error code.
