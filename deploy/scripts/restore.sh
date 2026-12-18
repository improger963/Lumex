#!/usr/bin/env bash
# LUMEX production restore — rebuild DB + media from a backup.
# ---------------------------------------------------------------------------
# DESTRUCTIVE to current data: it overwrites the MySQL schema/rows and the media
# volumes with the chosen backup. This is the documented rollback path after a
# bad migration (pair with the pre-deploy backup taken by deploy.sh).
#
# Usage:
#   deploy/scripts/restore.sh --db backups/db/<file>.sql.gz \
#                             [--media backups/media/<pub>.tar.gz \
#                              --private-media backups/media/<priv>.tar.gz] \
#                             [--yes]
#   deploy/scripts/restore.sh --latest [--yes]     # newest db + its media
#
# Always requires a typed confirmation unless --yes is passed.
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_prod_common.sh"

DB=""; MEDIA=""; PRIV_MEDIA=""; ASSUME_YES=0
while [ $# -gt 0 ]; do
  case "$1" in
    --db) DB="$2"; shift 2 ;;
    --media) MEDIA="$2"; shift 2 ;;
    --private-media) PRIV_MEDIA="$2"; shift 2 ;;
    --latest)
      DB="$(ls -1t "$ROOT_DIR"/backups/db/lumex-*.sql.gz 2>/dev/null | head -1 || true)"
      shift ;;
    --yes) ASSUME_YES=1; shift ;;
    -h|--help) sed -n '2,15p' "$0"; exit 0 ;;
    *) die "unknown flag: $1" ;;
  esac
done

require_env
detect_docker
[ -n "$DB" ] || die "no --db dump given (or --latest found none). Pass backups/db/<file>.sql.gz"
[ -f "$DB" ] || die "db dump not found: $DB"

echo
warn "This OVERWRITES the live database$([ -n "$MEDIA" ] && echo ' and public media')$([ -n "$PRIV_MEDIA" ] && echo ' and private media')."
warn "  db: ${DB#$ROOT_DIR/}"
[ -n "$MEDIA" ] && warn "  media: ${MEDIA#$ROOT_DIR/}"
[ -n "$PRIV_MEDIA" ] && warn "  private: ${PRIV_MEDIA#$ROOT_DIR/}"
echo

if [ "$ASSUME_YES" != "1" ]; then
  read -r -p "Type RESTORE to proceed: " ans
  [ "$ans" = "RESTORE" ] || die "aborted."
fi

# --- 1. stop the writers so nothing races the restore --------------------------
info "stopping app tier (mysql/redis stay up)"
compose stop app nginx reverb queue scheduler 2>/dev/null || true

# --- 2. database ----------------------------------------------------------------
info "importing database dump (dropping + recreating schema for the app user's db)"
gunzip -c "$DB" | compose exec -T mysql sh -c \
  'exec mysql -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE"'
ok "database restored"

# --- 3. media -------------------------------------------------------------------
load_volume() { # volume archive target-subpath(".")
  local vol="$1" archive="$2" extract_into="$3"
  info "restoring volume lumex-prod_$vol from ${archive#$ROOT_DIR/}"
  # wipe only the in-volume contents, then untar — never remove the volume itself
  $DOCKER_CMD run --rm \
      -v "lumex-prod_${vol}:/dst" \
      -v "$(dirname "$archive"):/src:ro" \
      alpine sh -c "rm -rf /dst/${extract_into}/* && tar -xzf /src/$(basename "$archive") -C /dst/${extract_into}"
}

if [ -n "$MEDIA" ]; then
  [ -f "$MEDIA" ] || die "media archive not found: $MEDIA"
  load_volume media_public "$MEDIA" "."
fi
if [ -n "$PRIV_MEDIA" ]; then
  [ -f "$PRIV_MEDIA" ] || die "private archive not found: $PRIV_MEDIA"
  load_volume storage "$PRIV_MEDIA" "app/private"
fi

# --- 4. bring the stack back -----------------------------------------------------
info "restarting app tier"
compose up -d app nginx reverb queue scheduler
compose exec -T app php artisan optimize:clear >/dev/null 2>&1 || true

ok "restore complete."
info "verify: curl https://<domain>/api/v1/health/ready"
