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
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
restore_snapshot=""
api_stopped=0
restart_api() {
  if [[ "$api_stopped" -eq 1 ]]; then docker compose up -d api >/dev/null || echo "WARNING: API restart failed; manual recovery is required." >&2; fi
}
cleanup_restore() {
  if [[ -n "$restore_snapshot" ]]; then rm -f -- "$restore_snapshot" "$restore_snapshot.sha256" || echo "WARNING: unable to remove restore snapshot temporary files." >&2; fi
  restart_api
}
trap cleanup_restore EXIT

# Snapshot the selected archive and validate that exact snapshot against the
# selected archive's checksum sidecar. The same immutable snapshot is restored.
if [[ ! -f "$file.sha256" || -L "$file.sha256" ]]; then
  echo "Required checksum file is missing or invalid: $file.sha256" >&2
  exit 1
fi
restore_snapshot="$(mktemp "${TMPDIR:-/tmp}/elmagd-restore.XXXXXX")"
if ! cp -- "$file" "$restore_snapshot"; then
  echo "Unable to snapshot backup archive: $file" >&2
  exit 1
fi
backup_name="$(basename -- "$file")"
mapfile -t checksum_lines < "$file.sha256"
if [[ "${#checksum_lines[@]}" -ne 1 || ! "${checksum_lines[0]}" =~ ^([[:xdigit:]]{64})\ \ (.+)$ ]]; then
  echo "Checksum sidecar must contain exactly one SHA-256 entry" >&2
  exit 1
fi
expected_digest="${BASH_REMATCH[1],,}"
sidecar_name="${BASH_REMATCH[2]}"
if [[ "$sidecar_name" != "$backup_name" ]]; then
  echo "Checksum sidecar filename does not match the selected backup" >&2
  exit 1
fi
actual_digest="$(sha256sum < "$restore_snapshot" | awk '{print $1}')"
if [[ "$actual_digest" != "$expected_digest" ]]; then
  echo "Backup checksum verification failed: $file" >&2
  exit 1
fi
snapshot_name="$(basename -- "$restore_snapshot")"
printf '%s  %s\n' "$expected_digest" "$snapshot_name" > "$restore_snapshot.sha256"
chmod 400 "$restore_snapshot"
"$SCRIPT_DIR/verify-backup.sh" "$restore_snapshot"

docker compose stop api
api_stopped=1
docker compose exec -T db pg_restore -U elmagd -d elmagd --clean --if-exists --no-owner --no-acl < "$restore_snapshot"
# Restart explicitly; clear trap state only after successful startup.
docker compose up -d api
api_stopped=0
echo "Restore command completed. Verify application health and business records before reopening traffic."
