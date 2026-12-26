#!/usr/bin/env bash
set -euo pipefail
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
if ! command -v docker >/dev/null 2>&1; then echo "docker is required" >&2; exit 1; fi
if ! [[ "$RETENTION_DAYS" =~ ^[0-9]+$ ]]; then echo "RETENTION_DAYS must be an integer" >&2; exit 1; fi
mkdir -p "$BACKUP_DIR"
stamp="$(date -u +%Y%m%dT%H%M%SZ)-$$"
final="$BACKUP_DIR/elmagd-${stamp}.dump"
tmp="$(mktemp "$BACKUP_DIR/.elmagd-${stamp}.XXXXXX.tmp")"
tmp_sum="$tmp.sha256"
cleanup() { rm -f "$tmp" "$tmp_sum"; }
trap cleanup EXIT
# Never publish a partial dump: validate the custom archive before atomic promotion.
docker compose exec -T db pg_dump -U elmagd -d elmagd -Fc --no-owner --no-acl > "$tmp"
docker compose exec -T db pg_restore --list < "$tmp" >/dev/null
# The sidecar must name the FINAL archive, not the temporary filename.
sha256sum "$tmp" | awk -v name="$(basename "$final")" '{print $1 "  " name}' > "$tmp_sum"
# Publish the checksum first; the dump becomes visible only after its sidecar exists.
mv "$tmp_sum" "$final.sha256"
mv "$tmp" "$final"
find "$BACKUP_DIR" -type f -name 'elmagd-*.dump' -mtime "+$RETENTION_DAYS" -delete
find "$BACKUP_DIR" -type f -name 'elmagd-*.dump.sha256' -mtime "+$RETENTION_DAYS" -delete
echo "Backup created and archive-validated: $final"
