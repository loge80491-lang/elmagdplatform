# R80 Backup Audit

Run from the project root:

```bash
./ops/audit-backups.sh ./backups
```

The command does not modify or delete backup files. It checks every `elmagd-*.dump` file using `ops/verify-backup.sh`, which validates the sidecar digest/name and asks the Compose PostgreSQL service to parse the archive with `pg_restore --list`. Any invalid archive makes the audit exit nonzero.
