#!/usr/bin/env bash
set -euo pipefail
strict_empty=0
BACKUP_DIR="./backups"
have_directory=0
usage() { echo "Usage: $0 [--strict-empty] [backup-directory]" >&2; }
for arg in "$@"; do
  case "$arg" in
    --strict-empty)
      if (( strict_empty )); then
        echo "Duplicate option: --strict-empty" >&2
        usage
        exit 2
      fi
      strict_empty=1
      ;;
    --*)
      echo "Unknown option: $arg" >&2
      usage
      exit 2
      ;;
    *)
      if (( have_directory )); then
        echo "Only one backup directory may be specified." >&2
        usage
        exit 2
      fi
      BACKUP_DIR="$arg"
      have_directory=1
      ;;
  esac
done
if [[ ! -d "$BACKUP_DIR" ]]; then
  echo "Backup directory does not exist: $BACKUP_DIR" >&2
  exit 2
fi
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
shopt -s nullglob
archives=("$BACKUP_DIR"/elmagd-*.dump)
if [[ ${#archives[@]} -eq 0 ]]; then
  echo "No backup archives found in: $BACKUP_DIR"
  if (( strict_empty )); then
    echo "STRICT EMPTY CHECK FAILED: at least one verified backup is required." >&2
    exit 3
  fi
  exit 0
fi
verified=0
failed=0
for archive in "${archives[@]}"; do
  if "$SCRIPT_DIR/verify-backup.sh" "$archive"; then
    ((verified+=1))
  else
    echo "INVALID BACKUP: $archive" >&2
    ((failed+=1))
  fi
done
printf 'Backup audit summary: verified=%d failed=%d total=%d\n' "$verified" "$failed" "${#archives[@]}"
if (( failed > 0 )); then exit 1; fi
