#!/usr/bin/env bash
# LUMEX production backup — MySQL dump + media volumes, with retention.
# ---------------------------------------------------------------------------
# Writes gzip'd logical dumps and media archives under ./backups/ (git-ignored)
# plus a manifest that ties every artifact (checksums) to the exact backend and
# client image IDs that produced them (audit F04 — rollback identity).
# Non-destructive: reads only; never touches the live volumes or tables.
#
# Usage:
#   deploy/scripts/backup.sh [--label TAG] [--retention-days N]
#
# Output:
#   backups/db/lumex-<utcstamp>-<label>.sql.gz
#   backups/media/lumex-<utcstamp>-<label>.tar.gz          (public media)
#   backups/media/lumex-<utcstamp>-<label>-private.tar.gz  (private storage)
#   backups/manifests/lumex-<utcstamp>-<label>.manifest    (sha256 + image ids)
#
# Restore with deploy/scripts/restore.sh. Off-site copies are the operator's
# responsibility (this host's disk is not an off-site backup); encrypt them in
# transit — see docs/DEPLOYMENT.md ("encrypted off-site backup").
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_prod_common.sh"

LABEL="manual"; RETENTION="${BACKUP_RETENTION_DAYS:-14}"
while [ $# -gt 0 ]; do
  case "$1" in
    --label) LABEL="$2"; shift 2 ;;
    --retention-days) RETENTION="$2"; shift 2 ;;
    -h|--help) sed -n '2,18p' "$0"; exit 0 ;;
    *) die "unknown flag: $1" ;;
  esac
done

require_env
detect_docker
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DB_DIR="$ROOT_DIR/backups/db"
MEDIA_DIR="$ROOT_DIR/backups/media"
MANIFEST_DIR="$ROOT_DIR/backups/manifests"
mkdir -p "$DB_DIR" "$MEDIA_DIR" "$MANIFEST_DIR"
MANIFEST="$MANIFEST_DIR/lumex-$STAMP-$LABEL.manifest"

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
# Audit F03: an empty/failed dump must never pass silently — verify integrity.
gzip -t "$DB_DUMP" || die "database dump failed integrity check: $DB_DUMP"
[ "$(stat -c%s "$DB_DUMP")" -gt 1024 ] || die "database dump suspiciously small ($(stat -c%s "$DB_DUMP") bytes)"
ok "database dump: $(du -h "$DB_DUMP" | cut -f1)"

# --- 2. media volumes ---------------------------------------------------------
# Audit F03: compose prefixes logical volumes with the project name
# (`lumex-prod_lumex_media_public`), and the tar MUST be anchored at the mount
# point — the old `-C "$src"` resolved against the container root, not the
# volume. Mount the resolved volume at /src and anchor inside it.
tar_volume() { # logical-volume sub-path out-file
  local vol="$1" sub="$2" out="$3" full
  full="$(resolve_volume "$vol")"
  info "archiving volume $full → ${out#$ROOT_DIR/}"
  if ! $DOCKER_CMD run --rm -v "$full:/src:ro" alpine test -d "/src/$sub"; then
    warn "volume path /src/$sub not present yet — writing an empty archive"
    tar -czf "$out" --files-from=/dev/null
    return 0
  fi
  $DOCKER_CMD run --rm \
      -v "$full:/src:ro" \
      -v "$MEDIA_DIR:/out" \
      alpine sh -c "tar -czf '/out/$(basename "$out")' -C '/src/$sub' ." \
      || die "failed to archive volume $full ($sub)"
  gzip -t "$out" || die "archive failed integrity check: $out"
}

tar_volume lumex_media_public  .           "$MEDIA_DIR/lumex-$STAMP-$LABEL.tar.gz"
tar_volume lumex_storage       app/private "$MEDIA_DIR/lumex-$STAMP-$LABEL-private.tar.gz"

# --- 3. manifest (audit F03/F04: checksums + release identity) ----------------
sha_of() { sha256sum "$1" | cut -d' ' -f1; }
BACKEND_ID="$(image_id lumex/backend:latest)"
CLIENT_ID="$(image_id lumex/client:latest)"
{
  printf '# LUMEX backup manifest — lumex-%s-%s\n' "$STAMP" "$LABEL"
  printf 'created=%s\n' "$STAMP"
  printf 'label=%s\n' "$LABEL"
  printf 'backend_image=%s\n' "${BACKEND_ID:-unknown}"
  printf 'client_image=%s\n' "${CLIENT_ID:-unknown}"
  printf 'db=%s\n' "${DB_DUMP#$ROOT_DIR/}"
  printf 'db_sha256=%s\n' "$(sha_of "$DB_DUMP")"
  printf 'media=%s\n' "${MEDIA_DIR#$ROOT_DIR/}/lumex-$STAMP-$LABEL.tar.gz"
  printf 'media_sha256=%s\n' "$(sha_of "$MEDIA_DIR/lumex-$STAMP-$LABEL.tar.gz")"
  printf 'media_private=%s\n' "${MEDIA_DIR#$ROOT_DIR/}/lumex-$STAMP-$LABEL-private.tar.gz"
  printf 'media_private_sha256=%s\n' "$(sha_of "$MEDIA_DIR/lumex-$STAMP-$LABEL-private.tar.gz")"
} > "$MANIFEST"
ok "manifest: ${MANIFEST#$ROOT_DIR/}"

# --- 4. retention -------------------------------------------------------------
info "applying retention (keep ${RETENTION} days)"
find "$DB_DIR"       -name 'lumex-*.sql.gz'   -type f -mtime "+$RETENTION" -delete 2>/dev/null || true
find "$MEDIA_DIR"    -name 'lumex-*.tar.gz'   -type f -mtime "+$RETENTION" -delete 2>/dev/null || true
find "$MANIFEST_DIR" -name 'lumex-*.manifest' -type f -mtime "+$RETENTION" -delete 2>/dev/null || true

ok "backup complete: $LABEL ($STAMP)"
info "off-site these files; the local disk is not an off-site backup."