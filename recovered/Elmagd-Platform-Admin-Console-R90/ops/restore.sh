#!/usr/bin/env bash
set -euo pipefail
file="${1:-}"
if [[ -z "$file" || ! -f "$file" || -L "$file" ]]; then
  echo "Usage: CONFIRM_RESTORE=YES CONFIRM_RESTORE_HOST=db CONFIRM_RESTORE_PORT=5432 CONFIRM_RESTORE_DATABASE=elmagd $0 path/to/backup.dump" >&2
  exit 2
fi
if [[ "${CONFIRM_RESTORE:-}" != "YES" ]]; then echo "Restore is destructive. Verify the target and set CONFIRM_RESTORE=YES." >&2; exit 1; fi
# Require explicit confirmation of the intended Compose database identity.
: "${CONFIRM_RESTORE_HOST:?Set CONFIRM_RESTORE_HOST=db}"
: "${CONFIRM_RESTORE_PORT:?Set CONFIRM_RESTORE_PORT=5432}"
: "${CONFIRM_RESTORE_DATABASE:?Set CONFIRM_RESTORE_DATABASE=elmagd}"
if [[ "$CONFIRM_RESTORE_HOST" != "db" || "$CONFIRM_RESTORE_PORT" != "5432" || "$CONFIRM_RESTORE_DATABASE" != "elmagd" ]]; then
  echo "Restore target confirmation does not match this Compose deployment (db:5432/elmagd)." >&2
  exit 1
fi
# Shared, non-destructive verifier is also usable as a preflight command.
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
"$SCRIPT_DIR/verify-backup.sh" "$file"
api_stopped=0
restart_api() {
  if [[ "$api_stopped" -eq 1 ]]; then docker compose up -d api >/dev/null || echo "WARNING: API restart failed; manual recovery is required." >&2; fi
}
trap restart_api EXIT
docker compose stop api
api_stopped=1
cat "$file" | docker compose exec -T db pg_restore -U elmagd -d elmagd --clean --if-exists --no-owner --no-acl
# Restart explicitly; clear trap state only after successful startup.
docker compose up -d api
api_stopped=0
trap - EXIT
echo "Restore command completed. Verify application health and business records before reopening traffic."
