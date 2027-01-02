# R85 release notes

- Reuses `backend/src/database-config.js` from the migration runner, matching API startup TLS validation and SSL options.
- Local loopback migrations without an explicit TLS mode now use the same local-development policy as the API.
- Remote migration targets still fail closed unless `PGSSLMODE=require` or `verify-full`; certificate validation remains enabled.
- Preserves explicit host, port, and database confirmation before loading the PostgreSQL driver or opening a connection.

## Release status

Software package only. R84 and earlier archives are preserved. No GitHub push, Render service, PostgreSQL database, deployment, or migration was performed. Real PostgreSQL integration remains pending a disposable staging database.
