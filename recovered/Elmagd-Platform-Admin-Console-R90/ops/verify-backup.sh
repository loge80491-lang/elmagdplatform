#!/usr/bin/env bash
set -euo pipefail
file="${1:-}"
if [[ -z "$file" || ! -f "$file" || -L "$file" ]]; then
  echo "Usage: $0 path/to/backup.dump (regular file, not symlink)" >&2
  exit 2
fi
if [[ ! -f "$file.sha256" || -L "$file.sha256" ]]; then
  echo "Required checksum file is missing or invalid: $file.sha256" >&2
  exit 1
fi
if ! command -v sha256sum >/dev/null 2>&1; then
  echo "sha256sum is required" >&2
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
# Validate and inspect one immutable snapshot so the bytes passed to pg_restore
# cannot differ from the bytes whose checksum was accepted.
snapshot="$(mktemp "${TMPDIR:-/tmp}/elmagd-backup-verify.XXXXXX")"
cleanup() { rm -f -- "$snapshot"; }
trap cleanup EXIT
if ! cp -- "$file" "$snapshot"; then
  echo "Unable to snapshot backup archive: $file" >&2
  exit 1
fi
actual_digest="$(sha256sum < "$snapshot" | awk '{print $1}')"
if [[ "$actual_digest" != "$expected_digest" ]]; then
  echo "Backup checksum verification failed: $file" >&2
  exit 1
fi
if ! command -v docker >/dev/null 2>&1; then
  echo "docker is required to validate the PostgreSQL archive" >&2
  exit 1
fi
# pg_restore --list parses the archive without changing database contents.
docker compose exec -T db pg_restore --list < "$snapshot" >/dev/null
echo "Backup checksum and PostgreSQL archive verified: $file"
