#!/usr/bin/env bash
set -euo pipefail
BACKEND="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="$(cd "$BACKEND/.." && pwd)"
cd "$BACKEND"
echo '[1/4] JavaScript syntax checks'
npm run check
echo '[2/4] Automated tests'
npm test
echo '[3/4] Shell scripts and migration inventory'
bash -n "$ROOT/ops/backup.sh" "$ROOT/ops/restore.sh" "$ROOT/ops/verify-backup.sh" "$ROOT/ops/audit-backups.sh"
test -x "$ROOT/ops/verify-backup.sh" && test -x "$ROOT/ops/audit-backups.sh"
for file in schema.sql 002_atomic_workflows.sql 003_api_foundation.sql 004_operations_and_audit.sql 005_mobility_lifecycle.sql 006_marketplace_catalog.sql 007_mobility_location.sql 008_platform_projects.sql 009_append_only_audit.sql 010_actor_token_version.sql 011_trip_location_retention.sql 012_project_quotes.sql 013_shared_rate_limits.sql 014_mobility_captain_presence.sql 015_mobility_nearest_dispatch.sql 016_mobility_route_fares.sql 017_mobility_pickup_code.sql 018_mobility_cash_ratings.sql 019_mobility_cancellation_incidents.sql 021_mobility_accept_lock_order.sql 022_mobility_accept_requires_online_captain.sql 023_mobility_accept_requires_fresh_presence.sql 024_mobility_accept_serializes_captain_assignments.sql 025_mobility_admin_suspension_guard.sql; do
  test -s "$BACKEND/$file" || { echo "Missing migration: $file" >&2; exit 1; }
done
echo '[4/4] Release package structure'
test -s "$BACKEND/Dockerfile" && test -s "$BACKEND/public/home.html" && test -s "$BACKEND/public/admin.html" && test -s "$BACKEND/public/portal.html" && test -s "$BACKEND/public/track.html"
test -s "$ROOT/docker-compose.yml" && test -s "$ROOT/.env.example" && test -s "$BACKEND/MIGRATION_OPERATIONS.md" && test -s "$ROOT/render.staging.yaml" && test -s "$ROOT/R90_STAGING_PREPARATION.md"
printf 'Release checks completed. PostgreSQL integration tests run only when TEST_DATABASE_URL is configured.\n'
