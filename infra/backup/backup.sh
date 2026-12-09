#!/usr/bin/env bash
# LUXORA Hub: daily PostgreSQL backup with rotation and optional off-site copy.
#
# Run it every night from cron on the server, e.g. at 02:30 Dubai time:
#   30 2 * * * /opt/luxora/infra/backup/backup.sh >> /var/log/luxora-backup.log 2>&1
#
# What it does
#   1. pg_dump of the whole database in PostgreSQL's custom format (compressed, and can be
#      restored table by table), written to a temporary file and checked with pg_restore --list
#   2. keeps the newest KEEP_DAILY daily copies, and every WEEKLY_DAY a weekly copy
#      (newest KEEP_WEEKLY kept)
#   3. optionally encrypts the copy (BACKUP_GPG_RECIPIENT) and uploads it to S3-compatible
#      storage (S3_BUCKET; AWS S3, Cloudflare R2, Wasabi, MinIO... via the aws CLI)
#
# Where the database is
#   - by default, the "postgres" service of the docker compose project in COMPOSE_DIR;
#   - or set DATABASE_URL to back up any reachable PostgreSQL with the local pg_dump.
#
# Settings (environment variables, all optional):
#   BACKUP_DIR=/var/backups/luxora   KEEP_DAILY=14   KEEP_WEEKLY=8   WEEKLY_DAY=5 (1=Mon … 7=Sun; 5=Fri)
#   COMPOSE_DIR=<repository root>    COMPOSE_PROJECT=<only if not "luxora">
#   DB_NAME=luxora_hub   DB_USER=luxora
#   DATABASE_URL=postgresql://...    (instead of docker compose)
#   S3_BUCKET=s3://my-bucket/luxora  S3_ENDPOINT_URL=https://<account>.r2.cloudflarestorage.com
#   BACKUP_GPG_RECIPIENT=backups@luxora.ae   (public key must be imported on the server)
# Restore guide: docs/08-deployment.md → "Backups and restore", and infra/backup/restore.sh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/luxora}"
KEEP_DAILY="${KEEP_DAILY:-14}"
KEEP_WEEKLY="${KEEP_WEEKLY:-8}"
WEEKLY_DAY="${WEEKLY_DAY:-5}"
COMPOSE_DIR="${COMPOSE_DIR:-$(cd "$SCRIPT_DIR/../.." && pwd)}"
DB_NAME="${DB_NAME:-luxora_hub}"
DB_USER="${DB_USER:-luxora}"

log() { echo "$(TZ=Asia/Dubai date '+%Y-%m-%d %H:%M:%S') [backup] $*"; }
fail() { log "FAILED: $*"; exit 1; }

mkdir -p "$BACKUP_DIR/daily" "$BACKUP_DIR/weekly"
chmod 700 "$BACKUP_DIR"

# Only one backup at a time
exec 9>"$BACKUP_DIR/.lock"
flock -n 9 || fail "another backup is still running"

stamp="$(TZ=Asia/Dubai date '+%Y-%m-%d_%H%M%S')"
file="$BACKUP_DIR/daily/${DB_NAME}_${stamp}.dump"
tmp="$file.partial"
trap 'rm -f "$tmp"' EXIT

compose() { docker compose ${COMPOSE_PROJECT:+-p "$COMPOSE_PROJECT"} --project-directory "$COMPOSE_DIR" -f "$COMPOSE_DIR/docker-compose.yml" "$@"; }

log "dumping $DB_NAME to $file"
if [[ -n "${DATABASE_URL:-}" ]]; then
  pg_dump --format=custom --compress=6 --no-owner --dbname="$DATABASE_URL" --file="$tmp"
  pg_restore --list "$tmp" >/dev/null || fail "the dump can't be read back"
else
  compose exec -T postgres pg_dump --format=custom --compress=6 --no-owner -U "$DB_USER" -d "$DB_NAME" >"$tmp"
  compose exec -T postgres pg_restore --list <"$tmp" >/dev/null || fail "the dump can't be read back"
fi
[[ -s "$tmp" ]] || fail "the dump is empty"
mv "$tmp" "$file"
chmod 600 "$file"
log "ok: $(du -h "$file" | cut -f1)"

# Weekly copy (a hard link: no extra disk space)
if [[ "$(TZ=Asia/Dubai date +%u)" == "$WEEKLY_DAY" ]]; then
  ln -f "$file" "$BACKUP_DIR/weekly/$(basename "$file")"
  log "kept as this week's copy"
fi

# Rotation: keep the newest N of each
prune() {
  local dir="$1" keep="$2"
  find "$dir" -maxdepth 1 -type f -name '*.dump' -printf '%T@ %p\n' | sort -rn | tail -n +"$((keep + 1))" | cut -d' ' -f2- |
    while read -r old; do rm -f -- "$old"; log "removed old backup $(basename "$old")"; done
}
prune "$BACKUP_DIR/daily" "$KEEP_DAILY"
prune "$BACKUP_DIR/weekly" "$KEEP_WEEKLY"

# Off-site copy
if [[ -n "${S3_BUCKET:-}" ]]; then
  upload="$file"
  if [[ -n "${BACKUP_GPG_RECIPIENT:-}" ]]; then
    gpg --batch --yes --trust-model always --encrypt --recipient "$BACKUP_GPG_RECIPIENT" --output "$file.gpg" "$file"
    upload="$file.gpg"
  fi
  endpoint=()
  [[ -n "${S3_ENDPOINT_URL:-}" ]] && endpoint=(--endpoint-url "$S3_ENDPOINT_URL")
  aws "${endpoint[@]}" s3 cp --only-show-errors "$upload" "${S3_BUCKET%/}/daily/$(basename "$upload")" || fail "upload to $S3_BUCKET failed"
  [[ "$upload" != "$file" ]] && rm -f "$upload"
  log "uploaded to ${S3_BUCKET%/}/daily/ (set a lifecycle rule on the bucket to delete old copies)"
fi

log "done"
