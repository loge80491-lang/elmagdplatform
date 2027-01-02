# R77 — Restore target confirmation

A destructive restore now requires explicit confirmation of the intended Compose database identity in addition to `CONFIRM_RESTORE=YES`:

- `CONFIRM_RESTORE_HOST=db`
- `CONFIRM_RESTORE_PORT=5432`
- `CONFIRM_RESTORE_DATABASE=elmagd`

The guard rejects mismatched values before checksum/archive checks and before stopping the API. It is tied to this release's Compose configuration; changing the database identity requires a reviewed code/configuration update.

This safety interlock does not replace an off-host backup, a staging restore rehearsal, or post-restore application checks.
