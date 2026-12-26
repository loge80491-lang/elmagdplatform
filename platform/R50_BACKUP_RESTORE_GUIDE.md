# R50 — Database backup and restore operations

- `ops/backup.sh` creates a PostgreSQL custom-format backup through the Compose database container, writes a SHA-256 checksum, and applies configurable local retention (default 14 days).
- `ops/restore.sh` requires the explicit `CONFIRM_RESTORE=YES` flag, verifies the checksum when present, stops the API, restores the dump, and restarts the API.

Examples:
```bash
BACKUP_DIR=/secure/backups RETENTION_DAYS=30 ./ops/backup.sh
CONFIRM_RESTORE=YES ./ops/restore.sh /secure/backups/elmagd-YYYYMMDDTHHMMSSZ.dump
```

Backups contain personal/business data. Store them encrypted off-host with restricted access; this script creates a local dump and checksum but does not encrypt, upload, or test a restore automatically. Always rehearse restores in staging and verify integrity before using the system. Do not restore over production without a maintenance window and a second backup.
