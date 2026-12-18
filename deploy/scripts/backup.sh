#!/usr/bin/env bash
# LUMEX production backup — MySQL dump + media volumes, with retention.
# ---------------------------------------------------------------------------
# Writes gzip'd logical dumps and media archives under ./backups/ (git-ignored).
# Non-destructive: reads only; never touches the live volumes or tables.
#
# Usage:
#   deploy/scripts/backup.sh [--label TAG] [--retention-days N]
#
# Output:
#   backups/db/lumex-<utcstamp>-<label>.sql.gz
#   backups/media/lumex-<utcstamp>-<label>.tar.gz          (public media)
#   backups/media/lumex-<utcstamp>-<label>-private.tar.gz  (private storage)
#
# Restore with deploy/scripts/restore.sh. Off-site copies are the operator's
# responsibility (this host's disk is not an off-site backup).
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_prod_common.sh"

LABEL="manual"; RETENTION="${BACKUP_RETENTION_DAYS:-14}"
while [ $# -gt 0 ]; do
  case "$1" in
    --label) LABEL="$2"; shift 2 ;;
    --retention-days) RETENTION="$2"; shift 2 ;;
    -h|--help) sed -n '2,17p' "$0"; exit 0 ;;
    *) die "unknown flag: $1" ;;
  esac
done

require_env
detect_docker
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DB_DIR="$ROOT_DIR/backups/db"
MEDIA_DIR="$ROOT_DIR/backups/media"
mkdir -p "$DB_DIR" "$MEDIA_DIR"

# Only run while the stack is up (backup is meaningless against stopped volumes).
if [ -z "$(compose ps --format '{{.Name}}' 2>/dev/null | grep mysql || true)" ]; then
  die "mysql container not running — start the stack first (deploy/scripts/deploy.sh)."
fi

# --- 1. database (single-transaction, consistent, no table locks) ------------
DB_DUMP="$DB_DIR/lumex-$STAMP-$LABEL.sql.gz"
info "dumping MySQL → ${DB_DUMP#$ROOT_DIR/}"
compose exec -T mysql sh -c \
  'exec mysqldump -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" \
     --single-transaction --quick --routines --triggers --events \
     --set-gtid-purged=OFF --default-character-set=utf8mb4 "$MYSQL_DATABASE"' \
  | gzip > "$DB_DUMP"
ok "database dump: $(du -h "$DB_DUMP" | cut -f1)"

# --- 2. media volumes ---------------------------------------------------------
# A throwaway container tars the named volume, so no host mount is needed and the
# live volume is only read.
tar_volume() { # volume path-in-container out-file
  local vol="$1" src="$2" out="$3"
  info "archiving volume $vol → ${out#$ROOT_DIR/}"
  detect_docker
  $DOCKER_CMD run --rm \
      -v "lumex-prod_${vol}:/src:ro" \
      -v "$MEDIA_DIR:/out" \
      alpine tar -czf "/out/$(basename "$out")" -C "$src" .
}

tar_volume media_public  . "$MEDIA_DIR/lumex-$STAMP-$LABEL.tar.gz"
tar_volume storage       app/private "$MEDIA_DIR/lumex-$STAMP-$LABEL-private.tar.gz"

# --- 3. retention -------------------------------------------------------------
info "applying retention (keep ${RETENTION} days)"
find "$DB_DIR"    -name 'lumex-*.sql.gz'    -type f -mtime "+$RETENTION" -delete 2>/dev/null || true
find "$MEDIA_DIR" -name 'lumex-*.tar.gz'    -type f -mtime "+$RETENTION" -delete 2>/dev/null || true

ok "backup complete: $LABEL ($STAMP)"
info "off-site these files; the local disk is not an off-site backup."
