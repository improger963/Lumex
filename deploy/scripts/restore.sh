#!/usr/bin/env bash
# LUMEX production restore — rebuild DB + media from ONE backup set.
# ---------------------------------------------------------------------------
# DESTRUCTIVE to current data: it overwrites the MySQL schema/rows and the media
# volumes with the chosen backup. This is the documented rollback path after a
# bad migration or bad release (audit F04).
#
# Usage:
#   deploy/scripts/restore.sh --latest [--yes] [--with-images]
#   deploy/scripts/restore.sh --backup <stamp-label> [--yes] [--with-images]
#       e.g. --backup 20261219T101500Z-pre-deploy
#
# What --latest/--backup guarantee (audit F04):
#   * the NEWEST manifest selects a PAIRED set — database AND both media
#     archives from the same backup (the old --latest picked a DB-only set);
#   * every artifact is checksum-verified and archive-tested BEFORE anything
#     live is touched (prevalidation, not post-hoc validation);
#   * a fresh "pre-restore" safety backup is taken first, so the restore itself
#     is reversible;
#   * --with-images retags lumex/backend:latest and lumex/client:latest to the
#     exact image IDs recorded in the manifest, so code and data move together.
#
# Migration control: on restart the app entrypoint runs ADDITIVE
# `migrate --force` (never destructive). To restore against old code WITHOUT
# migrating, temporarily add `LUMEX_SKIP_MIGRATE=1` to deploy/server.prod.env,
# run this script, then remove the line.
#
# Always requires a typed confirmation unless --yes is passed.
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_prod_common.sh"

SELECT=""; ASSUME_YES=0; WITH_IMAGES=0
while [ $# -gt 0 ]; do
  case "$1" in
    --latest) SELECT="latest"; shift ;;
    --backup) SELECT="$2"; shift 2 ;;
    --yes) ASSUME_YES=1; shift ;;
    --with-images) WITH_IMAGES=1; shift ;;
    -h|--help) sed -n '2,27p' "$0"; exit 0 ;;
    *) die "unknown flag: $1" ;;
  esac
done

require_env
detect_docker

# --- 1. select the backup set via its manifest --------------------------------
MANIFEST_DIR="$ROOT_DIR/backups/manifests"
MANIFEST=""
if [ "$SELECT" = "latest" ]; then
  MANIFEST="$(ls -1t "$MANIFEST_DIR"/lumex-*.manifest 2>/dev/null | head -1 || true)"
elif [ -n "$SELECT" ]; then
  MANIFEST="$MANIFEST_DIR/lumex-$SELECT.manifest"
  [ -f "$MANIFEST" ] || MANIFEST="$MANIFEST_DIR/$SELECT.manifest"
fi
[ -n "$MANIFEST" ] && [ -f "$MANIFEST" ] \
  || die "no matching manifest in $MANIFEST_DIR (run backup.sh first; --latest picks the newest)"
info "restore target: $(basename "$MANIFEST")"

manifest_val() { grep -E "^$1=" "$MANIFEST" | head -1 | cut -d= -f2-; }
DB_REL="$(manifest_val db)";           DB_SHA="$(manifest_val db_sha256)"
MEDIA_REL="$(manifest_val media)";     MEDIA_SHA="$(manifest_val media_sha256)"
PRIV_REL="$(manifest_val media_private)"; PRIV_SHA="$(manifest_val media_private_sha256)"
BACKEND_IMG="$(manifest_val backend_image)"; CLIENT_IMG="$(manifest_val client_image)"
[ -n "$DB_REL" ] || die "manifest has no db entry: $MANIFEST"

DB="$ROOT_DIR/$DB_REL"
MEDIA="$ROOT_DIR/$MEDIA_REL"
PRIV_MEDIA="$ROOT_DIR/$PRIV_REL"

# --- 2. prevalidation (audit F04: before ANY live change) ---------------------
verify_artifact() { # file expected-sha256 kind
  local f="$1" want="$2" kind="$3"
  [ -f "$f" ] || die "$kind archive missing: $f"
  [ -n "$want" ] || { warn "$kind has no recorded checksum (legacy manifest) — skipping sha check"; return 0; }
  local got; got="$(sha256sum "$f" | cut -d' ' -f1)"
  [ "$got" = "$want" ] || die "$kind checksum mismatch for $f (manifest: $want, actual: $got)"
  gzip -t "$f" || die "$kind archive failed gzip integrity check: $f"
}
verify_artifact "$DB"         "$DB_SHA"    "database"
verify_artifact "$MEDIA"      "$MEDIA_SHA" "public-media"
verify_artifact "$PRIV_MEDIA" "$PRIV_SHA"  "private-media"
ok "all artifacts prevalidated (checksums + gzip integrity)"

if [ "$WITH_IMAGES" = "1" ]; then
  $DOCKER_CMD image inspect "$BACKEND_IMG" >/dev/null 2>&1 \
    || die "backend image $BACKEND_IMG no longer present locally — restore without --with-images, or rebuild first"
  $DOCKER_CMD image inspect "$CLIENT_IMG" >/dev/null 2>&1 \
    || die "client image $CLIENT_IMG no longer present locally — restore without --with-images, or rebuild first"
fi

echo
warn "This OVERWRITES the live database, public media and private media."
warn "  db:      ${DB#$ROOT_DIR/}"
warn "  media:   ${MEDIA#$ROOT_DIR/}"
warn "  private: ${PRIV_MEDIA#$ROOT_DIR/}"
if [ "$WITH_IMAGES" = "1" ]; then
  warn "  images:  retag backend+client to ${BACKEND_IMG:0:19}… / ${CLIENT_IMG:0:19}…"
fi
echo

if [ "$ASSUME_YES" != "1" ]; then
  read -r -p "Type RESTORE to proceed: " ans
  [ "$ans" = "RESTORE" ] || die "aborted."
fi

# --- 3. safety backup of the CURRENT state (restore is reversible) ------------
info "taking a pre-restore safety backup of the current state"
"$DEPLOY_DIR/scripts/backup.sh" --label pre-restore \
  || die "pre-restore backup failed — aborting (nothing has been overwritten yet)"

# --- 4. stop the writers so nothing races the restore --------------------------
info "stopping app tier (mysql/redis stay up)"
compose stop app nginx reverb queue scheduler 2>/dev/null || true

# --- 5. database ----------------------------------------------------------------
info "importing database dump"
gunzip -c "$DB" | compose exec -T mysql sh -c \
  'exec mysql -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE"' \
  || die "database import failed — inspect the pre-restore backup to recover"
ok "database restored"

# --- 6. media (paired with the SAME backup set) -----------------------------------
load_volume() { # logical-volume archive target-subpath(".")
  local vol="$1" archive="$2" extract_into="$3" full
  full="$(resolve_volume "$vol")"
  info "restoring volume $full from ${archive#$ROOT_DIR/}"
  # wipe only the in-volume contents, then untar — never remove the volume itself
  $DOCKER_CMD run --rm \
      -v "$full:/dst" \
      -v "$(dirname "$archive"):/src:ro" \
      alpine sh -c "mkdir -p '/dst/$extract_into' && rm -rf \"/dst/$extract_into\"/* && tar -xzf '/src/$(basename "$archive")' -C '/dst/$extract_into'" \
      || die "failed to restore volume $full from $archive"
}
load_volume lumex_media_public "$MEDIA" "."
load_volume lumex_storage      "$PRIV_MEDIA" "app/private"

# --- 7. optional release rollback (audit F04: code + data together) -------------
if [ "$WITH_IMAGES" = "1" ]; then
  info "retagging images to the release recorded in the manifest"
  $DOCKER_CMD tag "$BACKEND_IMG" lumex/backend:latest
  $DOCKER_CMD tag "$CLIENT_IMG"  lumex/client:latest
  ok "backend+client retagged to the backup's release"
fi

# --- 8. bring the stack back -----------------------------------------------------
info "restarting app tier (entrypoint runs additive migrate --force)"
compose up -d app nginx reverb queue scheduler
compose exec -T app php artisan optimize:clear >/dev/null 2>&1 || true

ok "restore complete."
info "verify: curl https://<domain>/api/v1/health/ready"
info "to restore WITHOUT migrations: add LUMEX_SKIP_MIGRATE=1 to deploy/server.prod.env and rerun."