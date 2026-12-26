# R86 Release Notes

## Scope
R86 is a software-only continuation of R85. R85 and earlier archives remain preserved.

## Security correction
- Admin account provisioning now imports and uses the same `databaseSslConfig` policy as the API runtime and migration runner.
- Remote PostgreSQL connections fail closed when TLS mode is missing, invalid, or disabled.
- Loopback-only development behavior is consistent across all three database entry points.
- TLS validation occurs before loading the PostgreSQL driver or attempting a connection.
- Added regression tests guarding against a future TLS-policy bypass in admin provisioning.

## Release boundary
This is a software package only. No database was created, connected, migrated, modified, or restored. No GitHub push or deployment was performed.
