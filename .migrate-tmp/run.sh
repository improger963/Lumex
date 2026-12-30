#!/usr/bin/env bash
# LUMEX — production catalog migration orchestrator (run as root on the VPS).
#
#   sudo bash /home/lumex/catalog-migration/run.sh preflight
#   sudo bash /home/lumex/catalog-migration/run.sh apply
#
# Environment model (verified against the live host):
#   /opt/lumex/infra/.env         infra tier : MYSQL_DATABASE, MYSQL_USER, MYSQL_PASSWORD,
#                                              MYSQL_ROOT_PASSWORD, REDIS_PASSWORD
#   /opt/lumex/shared/stack.env   app tier   : REDIS_PASSWORD, LUMEX_GATEWAY_PORT,
#                                              LUMEX_SITE_URL, VITE_API_BASE_URL, LUMEX_REVERB_*
#   /opt/lumex/shared/laravel.env Laravel    : DB_*, APP_KEY (consumed by the app container only)
#
# Therefore this script NEVER expects MYSQL_* to be present in stack.env, and it never
# reads the infra env file either: the MySQL container already carries its own
# MYSQL_DATABASE / MYSQL_USER / MYSQL_PASSWORD / MYSQL_ROOT_PASSWORD (see
# /opt/lumex/infra/compose.yaml `mysql.environment`, plus its healthcheck which runs
# `MYSQL_PWD=$MYSQL_PASSWORD mysql -u$MYSQL_USER`). Every mysql/mysqldump call is executed
# INSIDE that container against those in-container variables, so no credential ever appears
# on a host command line, in a process list, in this log, or in application configuration.
# No credential is created, rotated or copied anywhere.
#
# preflight : backups + validation only, writes no catalog data
# apply     : re-validates, then imports catalog rows, media and opening stock
set -Eeuo pipefail

MODE="${1:-preflight}"
# Production paths. The LUMEX_MIG_* overrides exist only so the orchestrator can be
# dry-run against a mock harness; unset on the VPS they resolve to the real paths.
INBOX="${LUMEX_MIG_INBOX:-/home/lumex/catalog-migration}"
LOGS="$INBOX/logs"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
RUNLOG="$LOGS/$MODE-$STAMP.log"
BACKUP_ROOT="${LUMEX_MIG_BACKUP_BASE:-/opt/lumex/backups}/catalog-$STAMP"

MYSQL_CTR="${LUMEX_MIG_MYSQL_CONTAINER:-lumex-production-mysql-1}"
APP_CTR_BASE="${LUMEX_MIG_APP_CONTAINER:-lumex-app-app-1}"
STACK_ENV="${LUMEX_MIG_STACK_ENV:-/opt/lumex/shared/stack.env}"
LARAVEL_ENV="${LUMEX_MIG_LARAVEL_ENV:-/opt/lumex/shared/laravel.env}"
STORAGE_HOST="${LUMEX_MIG_STORAGE:-/opt/lumex/shared/storage}"
CONTAINER_LARAVEL_ROOT="/var/www/html"      # Dockerfile.app WORKDIR
CONTAINER_STAGING="/tmp/lumex-migration"    # container-local staging, removed after the run
APP_UID="${LUMEX_MIG_UID:-10001}"           # uid/gid of the unprivileged app user in the image
FALLBACK_SITE_ORIGIN="${LUMEX_MIG_ORIGIN:-https://lumex.am}"
FALLBACK_GATEWAY_PORT="${LUMEX_MIG_GATEWAY_PORT:-8082}"

mkdir -p "$LOGS"
exec > >(tee -a "$RUNLOG") 2>&1

log() { printf '\n### %s\n' "$*"; }
die() { printf 'ABORT: %s\n' "$*" >&2; exit 1; }

# The log must stay readable by the unprivileged deployment user afterwards.
finish() {
  local rc=$? owner
  owner="$(stat -c '%u:%g' "$INBOX" 2>/dev/null || echo 0:0)"
  chmod 644 "$RUNLOG" 2>/dev/null || true
  chown "$owner" "$RUNLOG" 2>/dev/null || chown "$APP_UID" "$RUNLOG" 2>/dev/null || true
  return $rc
}
trap finish EXIT

[ "$(id -u)" -eq 0 ] || die "must run as root (sudo)"
case "$MODE" in preflight|apply) ;; *) die "unknown mode '$MODE'" ;; esac

# ---------------------------------------------------------------- discovery
log "discovery"
command -v docker >/dev/null || die "docker not on PATH"
APP_CTR="$(docker ps --format '{{.Names}}' | grep -E "^${APP_CTR_BASE}\$|^lumex-app-app" | head -1 || true)"
[ -n "$APP_CTR" ] || die "$APP_CTR_BASE is not running"
[ "$(docker inspect -f '{{.State.Status}}' "$MYSQL_CTR" 2>/dev/null || echo absent)" = running ] \
  || die "$MYSQL_CTR is not running"
echo "app container  : $APP_CTR"
echo "mysql container: $MYSQL_CTR"

# reads one value out of an env file without sourcing it (no exports, no side effects)
env_get() { awk -v k="$2" 'index($0, k "=") == 1 { v = substr($0, length(k) + 2); gsub(/^["'"'"'"]|["'"'"'"]$/, "", v); print v; exit }' "$1" 2>/dev/null || true; }

# app-tier compose values are optional: they provide the site origin and the internal
# gateway port, never MySQL credentials. Secondary sources are laravel.env (APP_URL) and
# the published port of the web container, so the run has no hard dependency on any one file.
SITE_ORIGIN=""
GATEWAY_PORT=""
if [ -r "$STACK_ENV" ]; then
  SITE_ORIGIN="$(env_get "$STACK_ENV" LUMEX_SITE_URL)"
  GATEWAY_PORT="$(env_get "$STACK_ENV" LUMEX_GATEWAY_PORT)"
  echo "stack.env      : read (origin + gateway port only, no MySQL values)"
else
  echo "stack.env      : not readable — using secondary sources"
fi
if [ -z "$SITE_ORIGIN" ]; then SITE_ORIGIN="$(env_get "$LARAVEL_ENV" APP_URL)"; fi
if [ -z "$SITE_ORIGIN" ]; then SITE_ORIGIN="$FALLBACK_SITE_ORIGIN"; fi
if [ -z "$GATEWAY_PORT" ]; then
  WEB_CTR="$(docker ps --format '{{.Names}}' | grep -E '^lumex-app-web' | head -1 || true)"
  if [ -n "$WEB_CTR" ]; then
    GATEWAY_PORT="$(docker port "$WEB_CTR" 80/tcp 2>/dev/null | grep -oE '127\.0\.0\.1:[0-9]+' | head -1 | cut -d: -f2 || true)"
  fi
fi
if [ -z "$GATEWAY_PORT" ]; then GATEWAY_PORT="$FALLBACK_GATEWAY_PORT"; fi
case "$SITE_ORIGIN" in https://*) ;; *) die "unexpected site origin '$SITE_ORIGIN' (expected an https:// production origin)" ;; esac
echo "site origin    : $SITE_ORIGIN"
echo "gateway port   : $GATEWAY_PORT"

# the Laravel root inside the app container: prefer the image WORKDIR, then known candidates
CTR_WORKDIR="$(docker inspect -f '{{.Config.WorkingDir}}' "$APP_CTR" 2>/dev/null || true)"
for cand in "$CTR_WORKDIR" "$CONTAINER_LARAVEL_ROOT" /var/www/current; do
  if [ -n "$cand" ] && docker exec "$APP_CTR" test -f "$cand/artisan"; then
    CONTAINER_LARAVEL_ROOT="$cand"
    break
  fi
done

# ------------------------------------------------- in-container DB accessors
# Credentials are resolved INSIDE the container from its own environment and are never
# printed, never placed on a host command line and never copied into application config.
db_val() {  # $1 = credential set, $2 = scalar query (passed as an env var, never on the CLI)
  docker exec -i -e LUMEX_DB_WHO="$1" -e LUMEX_DB_Q="$2" "$MYSQL_CTR" sh -c '
    if [ "$LUMEX_DB_WHO" = root ]; then U=root; P="$MYSQL_ROOT_PASSWORD"; else U="$MYSQL_USER"; P="$MYSQL_PASSWORD"; fi
    MYSQL_PWD="$P"; export MYSQL_PWD
    exec mysql -u "$U" --batch --raw -N -e "$LUMEX_DB_Q" "$MYSQL_DATABASE"
  '
}
db_dump() {  # $1 = credential set; remaining args = mysqldump flags (schema from container env)
  local who="$1"; shift
  docker exec -i -e LUMEX_DB_WHO="$who" -e LUMEX_DUMP_FLAGS="$*" "$MYSQL_CTR" sh -c '
    if [ "$LUMEX_DB_WHO" = root ]; then U=root; P="$MYSQL_ROOT_PASSWORD"; else U="$MYSQL_USER"; P="$MYSQL_PASSWORD"; fi
    [ -n "$U" ] && [ -n "$P" ] || { echo "no $LUMEX_DB_WHO credentials available" >&2; exit 65; }
    MYSQL_PWD="$P"; export MYSQL_PWD
    # $LUMEX_DUMP_FLAGS is intentionally word-split: it carries only static mysqldump flags
    # shellcheck disable=SC2086
    exec mysqldump -u "$U" $LUMEX_DUMP_FLAGS --databases "$MYSQL_DATABASE"
  '
}

# The application user is the preferred (least-privilege) identity; probe it without
# revealing anything sensitive.
DB_NAME="$(db_val app 'SELECT DATABASE()' || true)"
[ -n "$DB_NAME" ] || DB_NAME="$(db_val root 'SELECT DATABASE()' || true)"
[ -n "$DB_NAME" ] || die "cannot resolve the schema name from $MYSQL_CTR"
DB_ID="$(db_val app 'SELECT CURRENT_USER()' || true)"
[ -n "$DB_ID" ] || DB_ID="(application user not usable — falling back to root)"
DB_VER="$(db_val app 'SELECT @@version' || db_val root 'SELECT @@version' || echo unknown)"
echo "schema         : $DB_NAME"
echo "db identity    : $DB_ID on MySQL $DB_VER"
db_val app 'SHOW GRANTS FOR CURRENT_USER()' 2>/dev/null | sed 's/^/  grants       : /' || true

TABLES="$(db_val app "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_TYPE='BASE TABLE'" || true)"
[ -n "$TABLES" ] || TABLES="$(db_val root "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_TYPE='BASE TABLE'" || true)"
[ -n "$TABLES" ] || die "cannot count base tables in $DB_NAME"
echo "base tables    : $TABLES"

DISK_FREE_KB="$(df -Pk /opt/lumex | awk 'NR==2{print $4}')"
[ "${DISK_FREE_KB:-0}" -gt 2097152 ] || die "less than 2 GB free on /opt/lumex for the backup"

# Container-side Laravel root must be the real one; the host release path is not authoritative.
docker exec "$APP_CTR" test -f "$CONTAINER_LARAVEL_ROOT/artisan" \
  || die "no artisan inside $APP_CTR at any candidate Laravel root (checked WORKDIR '$CTR_WORKDIR')"
docker exec -u "$APP_UID" "$APP_CTR" test -w "$CONTAINER_LARAVEL_ROOT/storage/app/public" \
  || die "uid $APP_UID cannot write $CONTAINER_LARAVEL_ROOT/storage/app/public inside $APP_CTR"
echo "laravel root   : $CONTAINER_LARAVEL_ROOT (inside $APP_CTR, uid $APP_UID writable)"

# ---------------------------------------------------------------- pre counts
# Counted per table on purpose: one UNION over a table this production schema does not
# have (or a single privilege error) would fail the whole statement, and under
# `set -Eeuo pipefail` that would abort the run BEFORE any backup is taken. A table that
# cannot be read is reported as n/a and never blocks the migration.
COUNT_TABLES=(
  categories category_translations brands products product_translations product_variants
  product_images promotions promotion_targets promotion_benefits promotion_translations
  media_assets inventory_balances inventory_movements warehouses price_lists users
  content_records
)

tbl_count() {  # $1 = table -> row count on stdout, empty when it cannot be read
  local t="$1" v
  v="$(db_val app "SELECT COUNT(*) FROM \`$t\`" 2>/dev/null || true)"
  [ -n "$v" ] || v="$(db_val root "SELECT COUNT(*) FROM \`$t\`" 2>/dev/null || true)"
  printf '%s' "$v"
}

print_counts() {  # extra tables may be appended to the standard set
  local t n
  for t in "${COUNT_TABLES[@]}" "$@"; do
    n="$(tbl_count "$t")"
    printf '  %-24s %s\n' "$t" "${n:-n/a}"
  done
}

log "current production catalog counts (pre-backup)"
print_counts

# ---------------------------------------------------------------- backups
log "backup: $BACKUP_ROOT"
mkdir -p "$BACKUP_ROOT"; chmod 700 "$BACKUP_ROOT"
DUMP_SQL="$BACKUP_ROOT/${DB_NAME}-pre-catalog-$STAMP.sql"
BGZ="$DUMP_SQL.gz"
: > "$DUMP_SQL"

verify_dump() {  # $1 = file expected to hold a complete --databases dump
  local f="$1" n
  [ -s "$f" ] || { echo "  dump is empty"; return 1; }
  grep -q 'Dump completed on' "$f" || { echo "  dump has no completion marker (truncated)"; return 1; }
  grep -q "^CREATE DATABASE" "$f" || { echo "  dump is not a --databases dump"; return 1; }
  n="$(grep -c '^CREATE TABLE' "$f" || true)"
  [ "$n" -eq "$TABLES" ] || { echo "  dump holds $n table(s), schema has $TABLES"; return 1; }
  for t in migrations users products categories brands inventory_balances promotions media_assets; do
    grep -q "^CREATE TABLE \`$t\`" "$f" || { echo "  dump is missing table \`$t\`"; return 1; }
  done
  echo "  verified: $n/$TABLES tables, completion marker present"
  return 0
}

# Required flag set first; the optional object dumpers degrade only because the schema
# provably contains no routines/triggers/events (verified against the source DB, and no
# migration in the repository creates one).
DUMP_TRY=(
  "app|--single-transaction --no-tablespaces --set-gtid-purged=OFF --routines --triggers --events"
  "app|--single-transaction --no-tablespaces --set-gtid-purged=OFF"
  "root|--single-transaction --no-tablespaces --set-gtid-purged=OFF --routines --triggers --events"
  "root|--single-transaction --no-tablespaces --set-gtid-purged=OFF"
)
DUMP_OK=0
for attempt in "${DUMP_TRY[@]}"; do
  who="${attempt%%|*}"; flags="${attempt#*|}"
  echo "-- attempting dump as $who user"
  rm -f "$DUMP_SQL" "$DUMP_SQL.err"
  if db_dump "$who" $flags > "$DUMP_SQL" 2>>"$DUMP_SQL.err" && verify_dump "$DUMP_SQL"; then
    DUMP_OK=1; DUMP_WHO="$who"
    echo "  database backup taken with the $who credential set"
    break
  fi
  [ -f "$DUMP_SQL.err" ] && sed -n '1,3p' "$DUMP_SQL.err" | sed 's/^/  mysqldump: /' || true
done
[ "$DUMP_OK" -eq 1 ] || { rm -f "$DUMP_SQL"; die "no usable mysqldump credential set — refusing to migrate without a verified database backup"; }
rm -f "$DUMP_SQL.err"

gzip -9 "$DUMP_SQL"
test -s "$BGZ" || die "compressed database backup is empty"
gzip -t "$BGZ" || die "compressed database backup is corrupt"

if [ -d "$STORAGE_HOST/app" ]; then
  STG_TAR="$BACKUP_ROOT/storage-pre-catalog-$STAMP.tar.gz"
  # The storefront is live and writes under storage/framework, so tar routinely exits 1
  # ("file changed as we read it"). That is not a reason to refuse the migration; a real
  # failure (rc > 1) is. The archive is integrity-tested either way.
  set +e
  tar -czf "$STG_TAR" -C "$STORAGE_HOST" app
  TRC=$?
  set -e
  [ "$TRC" -le 1 ] || { rm -f "$STG_TAR"; die "media backup failed (tar rc=$TRC)"; }
  [ "$TRC" -eq 0 ] || echo "  note: tar rc=1 — a storage file changed while being read; archive still complete"
  test -s "$STG_TAR" || die "media backup is empty"
  gzip -t "$STG_TAR" || die "media backup archive is corrupt"
  tar -tzf "$STG_TAR" | wc -l | sed 's/^/media backup entries: /'
  MEDIA_BACKUP="$STG_TAR"
else
  MEDIA_BACKUP=""
  echo "no $STORAGE_HOST/app tree yet — nothing to back up on disk"
fi

du -sh "$BACKUP_ROOT"/* 2>/dev/null | sed 's/^/  /' || true
( cd "$BACKUP_ROOT" && sha256sum ./* ) | sed 's/^/  sha256 /'

log "restore point (reference only — do not paste blindly; the operator reviews first)"
cat <<EOF
  # database: the verified dump was produced with --databases, restoring replaces schema '$DB_NAME' wholesale
  gunzip -c $BGZ | docker exec -i $MYSQL_CTR sh -c 'MYSQL_PWD="\$MYSQL_PASSWORD"; export MYSQL_PWD; exec mysql -u "\$MYSQL_USER"'
EOF
if [ -n "$MEDIA_BACKUP" ]; then
  cat <<EOF
  # media: this tarball holds the exact pre-migration app/ tree (public, private, tmp)
  tar -tzf $MEDIA_BACKUP | head
  # added files land under app/public/media/categories and app/public/products/<id>
EOF
fi

# ---------------------------------------------------------------- bundle
log "bundle staging"
for f in bundle/export.php bundle/media_manifest.json migrate_catalog.php; do
  [ -f "$INBOX/$f" ] || die "missing $INBOX/$f — the prepared bundle was not transferred correctly"
done
sha256sum "$INBOX/migrate_catalog.php" "$INBOX/bundle/export.php" "$INBOX/bundle/media_manifest.json" \
  | sed 's/^/  staged /'
if [ -d "$INBOX/bundle/media" ]; then
  find "$INBOX/bundle/media" -type f | wc -l | sed 's/^/  staged media files: /'
else
  die "missing $INBOX/bundle/media — the staged media tree is incomplete"
fi

# docker cp merges into an existing directory, so clear our own container-local staging first
docker exec "$APP_CTR" rm -rf "$CONTAINER_STAGING"
docker cp "$INBOX/bundle" "$APP_CTR:$CONTAINER_STAGING"
docker cp "$INBOX/migrate_catalog.php" "$APP_CTR:$CONTAINER_STAGING/migrate_catalog.php"
docker exec "$APP_CTR" sh -c "ls -l $CONTAINER_STAGING | head -6"
docker exec "$APP_CTR" php -l "$CONTAINER_STAGING/migrate_catalog.php"

# ---------------------------------------------------------------- driver
run_driver() {
  docker exec -u "$APP_UID" -i "$APP_CTR" php "$CONTAINER_STAGING/migrate_catalog.php" \
    --bundle="$CONTAINER_STAGING" --stage="$1" --site-origin="$SITE_ORIGIN" \
    --laravel-root="$CONTAINER_LARAVEL_ROOT"
}

log "driver preflight"
set +e
run_driver preflight
PREFLIGHT_RC=$?
set -e
echo "preflight exit code: $PREFLIGHT_RC"

if [ "$MODE" = "preflight" ]; then
  log "preflight finished (no catalog data written)"
  [ "$PREFLIGHT_RC" -eq 0 ] && echo "RESULT: VALIDATED — safe to apply" || echo "RESULT: VALIDATION FAILED"
  exit "$PREFLIGHT_RC"
fi

if [ "$PREFLIGHT_RC" -ne 0 ]; then
  log "apply skipped because validation failed"
  exit 1
fi

log "driver apply"
set +e
run_driver apply
APPLY_RC=$?
set -e
echo "apply exit code: $APPLY_RC"

log "post-apply production counts"
print_counts inventory_adjustments inventory_reservations

log "media on disk"
find "$STORAGE_HOST/app/public" -type f -printf '%s\t%p\n' 2>/dev/null | sort -k2 | head -60 || true
find "$STORAGE_HOST/app/public" -type f 2>/dev/null | wc -l | sed 's|^|total files under app/public: |' || true

log "health"
docker exec -u "$APP_UID" "$APP_CTR" php "$CONTAINER_LARAVEL_ROOT/artisan" about 2>&1 | head -22 || true
code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$GATEWAY_PORT/api/v1/health/ready" || echo 000)
echo "gateway /api/v1/health/ready -> $code"
curl -s "http://127.0.0.1:$GATEWAY_PORT/api/v1/catalog/products?per_page=1" | head -c 400 || true; echo
curl -s "http://127.0.0.1:$GATEWAY_PORT/api/v1/catalog/categories" | head -c 400 || true; echo
pub=$(curl -s -o /dev/null -w '%{http_code}' "$SITE_ORIGIN/api/v1/catalog/products?per_page=1" || echo 000)
echo "public $SITE_ORIGIN catalog -> $pub"

log "cleanup of staged bundle inside container"
docker exec "$APP_CTR" rm -rf "$CONTAINER_STAGING" || true

echo
echo "RESULT: $MODE completed with apply rc=$APPLY_RC; verified backup ($DUMP_WHO dump) at $BACKUP_ROOT; log $RUNLOG"
exit "$APPLY_RC"
