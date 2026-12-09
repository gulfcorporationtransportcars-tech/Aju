#!/usr/bin/env bash
# LUXORA Hub: restore a backup made by backup.sh. THIS REPLACES THE CURRENT DATABASE.
#
#   infra/backup/restore.sh /var/backups/luxora/daily/luxora_hub_2026-12-09_0230.dump --yes-replace-the-database
#
# Steps: stops the apps (so nobody writes during the restore), takes a safety backup of
# the current database, restores the file, applies any newer migrations, starts the apps.
# Encrypted copies from S3 must be decrypted first: gpg --output x.dump --decrypt x.dump.gpg
#
# Uses the docker compose "postgres" service in COMPOSE_DIR, or DATABASE_URL if set
# (then stop and start the apps yourself).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE_DIR="${COMPOSE_DIR:-$(cd "$SCRIPT_DIR/../.." && pwd)}"
DB_NAME="${DB_NAME:-luxora_hub}"
DB_USER="${DB_USER:-luxora}"
file="${1:-}"

if [[ -z "$file" || ! -f "$file" || "${2:-}" != "--yes-replace-the-database" ]]; then
  echo "Usage: $0 <backup.dump> --yes-replace-the-database" >&2
  exit 2
fi

log() { echo "$(TZ=Asia/Dubai date '+%Y-%m-%d %H:%M:%S') [restore] $*"; }
compose() { docker compose ${COMPOSE_PROJECT:+-p "$COMPOSE_PROJECT"} --project-directory "$COMPOSE_DIR" -f "$COMPOSE_DIR/docker-compose.yml" "$@"; }

if [[ -n "${DATABASE_URL:-}" ]]; then
  pg_restore --list "$file" >/dev/null
  log "safety copy of the current database"
  pg_dump --format=custom --no-owner --dbname="$DATABASE_URL" --file="$file.before-restore.dump"
  log "restoring $file"
  pg_restore --clean --if-exists --no-owner --single-transaction --dbname="$DATABASE_URL" "$file"
  log "done. Start the API: it applies any newer migrations on start."
  exit 0
fi

compose exec -T postgres pg_restore --list <"$file" >/dev/null
log "stopping the apps"
compose stop nginx web admin worker api
log "safety copy of the current database to $file.before-restore.dump"
compose exec -T postgres pg_dump --format=custom --no-owner -U "$DB_USER" -d "$DB_NAME" >"$file.before-restore.dump"
log "restoring $file"
compose exec -T postgres pg_restore --clean --if-exists --no-owner --single-transaction -U "$DB_USER" -d "$DB_NAME" <"$file"
log "starting the apps (the API applies any newer migrations on start)"
compose up -d --no-build
log "done"
