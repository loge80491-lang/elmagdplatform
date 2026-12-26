# R84 release notes

- Fixed a deployment configuration mismatch where Render's PostgreSQL TLS setting was `true` while the API only recognized `require`.
- Added one shared database TLS configuration helper for API startup.
- Remote PostgreSQL connections now fail closed unless `PGSSLMODE=require` or `verify-full`; certificate validation remains enabled.
- TLS may be disabled only for loopback development databases.
- Updated the Render Blueprint to use `PGSSLMODE=require`.
- Added automated tests for valid TLS modes, invalid/missing remote TLS settings, loopback development mode, and PostgreSQL URL validation.

## Release status

Software package only. Not deployed. No PostgreSQL instance was created or modified. No migrations were applied. PostgreSQL integration tests remain pending a disposable staging database.
