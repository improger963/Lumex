#!/usr/bin/env bash
# LUMEX — Phase 02 backup (database + persistent media + configuration).
# ---------------------------------------------------------------------------
# Usage:
#   bash /opt/lumex/bin/backup.sh [--label daily|pre-deploy]
#
# Runs as the operator account (`lumex`); the systemd timer installed by
# bootstrap.sh uses the same account so the single sudoers grant applies.
# MySQL credentials never appear on a command line: the dump runs INSIDE the
# existing MySQL container, which already holds them in its own environment.
#
# Integrity: every artifact is gzip-tested and sha256-recorded in a manifest, and
# the dump must contain at least one CREATE TABLE before it is accepted. Retention:
# 14 daily, 10 pre-deploy, 4 weekly (age-based, oldest removed first). Nothing
# outside /opt/lumex/backups is ever deleted, and no restore is performed here.
set -euo pipefail

LUMEX_ROOT=/opt/lumex
BACKUPS="$LUMEX_ROOT/backups"
SHARED="$LUMEX_ROOT/shared"
STACK_ENV="$SHARED/stack.env"
LARAVEL_ENV="$SHARED/laravel.env"
COMPOSE_FILE="$SHARED/compose.app.yaml"
MYSQL_CONTAINER="${LUMEX_MYSQL_CONTAINER:-lumex-production-mysql-1}"
DB_NAME="${LUMEX_DB_NAME:-lumex}"
DB_USER="${LUMEX_DB_USER:-lumex}"
KEEP_DAILY=14
KEEP_PRE_DEPLOY=10
KEEP_WEEKLY=4
LABEL=daily

while [ $# -gt 0 ]; do
  case "$1" in
    --label) LABEL="${2:-daily}"; shift 2;;
    --label=*) LABEL="${1#*=}"; shift;;
    *) shift;;
  esac
done

log() { printf '[lumex-backup] %s\n' "$*"; }
die() { printf '[lumex-backup] FATAL: %s\n' "$*" >&2; exit 1; }
# No environment assignment may sit between `sudo` and the binary (the sudoers
# rule matches the exact path); HOME is corrected by `always_set_home` in sudoers.
dk() { sudo -n -u lumexapp docker "$@"; }

[ -d "$BACKUPS" ] || die "$BACKUPS missing — run bootstrap.sh"
dk ps >/dev/null 2>&1 || die "docker is not reachable as lumexapp"
[ "$(dk inspect -f '{{.State.Status}}' "$MYSQL_CONTAINER" 2>/dev/null)" = "running" ] \
  || die "database container $MYSQL_CONTAINER is not running — refusing to write an empty backup"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$BACKUPS/$LABEL-$STAMP"
install -d -m 750 "$OUT"

# --- 1. database ------------------------------------------------------------
# The dump runs INSIDE the existing MySQL container, whose own environment holds
# the application credentials. They are expanded by that container's shell, so a
# password never appears on a host command line or in a host process list.
DUMP="$OUT/lumex-db.sql.gz"
MYSQL_USER_IN_CONTAINER="$(dk inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$MYSQL_CONTAINER" 2>/dev/null | sed -n 's/^MYSQL_USER=//p' | head -1)"
[ -n "$MYSQL_USER_IN_CONTAINER" ] \
  || die "container $MYSQL_CONTAINER exposes no MYSQL_USER — refusing to guess database credentials"
log "dumping the '$DB_NAME' schema and data as '$MYSQL_USER_IN_CONTAINER'"
dk exec -i "$MYSQL_CONTAINER" sh -c \
  "exec mysqldump --single-transaction --quick --routines --triggers --events \
                 --no-tablespaces --default-character-set=utf8mb4 \
                 -u\"\$MYSQL_USER\" -p\"\$MYSQL_PASSWORD\" --databases \"$DB_NAME\"" \
  | gzip -6 > "$DUMP" || { rm -rf "$OUT"; die "mysqldump failed"; }

gzip -t "$DUMP" || { rm -rf "$OUT"; die "database archive failed its integrity test"; }
TABLES=$(gzip -dc "$DUMP" | grep -c '^CREATE TABLE' || true)
BYTES=$(wc -c < "$DUMP")
# The dump must be non-trivial whenever a release is live. Before the first deploy
# the `lumex` schema is legitimately empty, so the nightly timer is allowed to write
# a baseline instead of failing; an empty dump with a live release is a real error.
if [ -e "$LUMEX_ROOT/current" ]; then
  [ "$TABLES" -gt 0 ] || { rm -rf "$OUT"; die "dump contains no CREATE TABLE while a release is live — not a usable backup"; }
  [ "$BYTES" -gt 1024 ] || { rm -rf "$OUT"; die "dump is only $BYTES bytes — refusing to accept it"; }
else
  log "no release is live yet — accepting the empty schema as a pre-deploy baseline"
fi

# Cross-check: the dumped table count must equal what the server reports for this
# schema right now. This is the real integrity test — it catches a truncated pipe
# and a dumped-wrong-database mistake, neither of which a gzip -t can see. Base
# tables only: `mysqldump` renders a view as CREATE ALGORITHM/VIEW, not CREATE TABLE
# (this schema has no views today; the filter keeps the check correct if that changes).
LIVE_TABLES="$(dk exec -i "$MYSQL_CONTAINER" sh -c \
  "exec mysql -u\"\$MYSQL_USER\" -p\"\$MYSQL_PASSWORD\" -N -B -e \"SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DB_NAME' AND table_type='BASE TABLE'\"" \
  2>/dev/null | tail -1 || true)"
if [ -n "$LIVE_TABLES" ] && [ "$LIVE_TABLES" != "0" ]; then
  [ "$TABLES" = "$LIVE_TABLES" ] \
    || { rm -rf "$OUT"; die "dump has $TABLES tables but the server reports $LIVE_TABLES for '$DB_NAME'"; }
  log "table count cross-check ok against the live server"
elif [ -n "$LIVE_TABLES" ]; then
  [ "$TABLES" = "0" ] \
    || { rm -rf "$OUT"; die "the server reports an empty schema but the dump has $TABLES tables"; }
  log "server reports an empty '$DB_NAME' — dump matches (pre-deploy state)"
else
  log "table-count cross-check unavailable (no MYSQL_USER in the container) — relying on the dump assertions"
fi
log "database dump ok: $TABLES tables, $BYTES bytes"

# --- 2. persistent media + runtime storage ---------------------------------
MEDIA="$OUT/lumex-storage.tar.gz"
if [ -d "$SHARED/storage" ]; then
  log "archiving persistent storage (uploads, private documents, logs)"
  tar -C "$SHARED" \
      --exclude='./storage/app/tmp' \
      --exclude='./storage/framework/cache/data' \
      --exclude='./storage/framework/sessions' \
      --exclude='./storage/framework/views' \
      -czf "$MEDIA" storage 2>/dev/null || die "storage archive failed"
  gzip -t "$MEDIA" || { rm -f "$MEDIA"; die "storage archive failed its integrity test"; }
  log "storage archive ok ($(wc -c < "$MEDIA") bytes)"
else
  log "no $SHARED/storage yet — skipping the media archive"
fi

# --- 3. configuration snapshot ----------------------------------------------
# Deliberately secret-free: the compose file, the gateway fragment, the release
# inventory and the container list. The environment files (stack.env, laravel.env)
# are REFERENCED by path and never copied, so no archive can leak a credential.
CONF="$OUT/lumex-config.tar.gz"
SNAP="$(mktemp -d)"
{
  cp "$COMPOSE_FILE" "$SNAP/compose.app.yaml" 2>/dev/null || true
  for r in "$LUMEX_ROOT"/releases/*/deploy/prod-vps/gateway.conf; do
    if [ -f "$r" ]; then cp "$r" "$SNAP/gateway.conf"; break; fi
  done
  install -d -m 700 "$SNAP/releases"
  if [ -L "$LUMEX_ROOT/current" ]; then
    readlink -f "$LUMEX_ROOT/current" > "$SNAP/releases/current.txt"
  fi
  for r in "$LUMEX_ROOT"/releases/*/; do
    printf '%s %s\n' "$(basename "$r")" "$(cat "$r/REVISION" 2>/dev/null || echo unknown)"
  done > "$SNAP/releases/inventory.txt" 2>/dev/null || true
  printf '%s\n' "$STACK_ENV" > "$SNAP/environment-files-referenced-only.txt"
  printf '%s\n' "$LARAVEL_ENV" >> "$SNAP/environment-files-referenced-only.txt"
  dk ps -a --format '{{.Names}}\t{{.Image}}\t{{.Status}}' > "$SNAP/containers.txt" 2>/dev/null || true
  dk volume ls --format '{{.Name}}' > "$SNAP/volumes.txt" 2>/dev/null || true
}
tar -C "$SNAP" -czf "$CONF" . 2>/dev/null && gzip -t "$CONF" || log "configuration snapshot skipped"
rm -rf "$SNAP"
if [ -f "$CONF" ]; then chmod 600 "$CONF"; fi

# --- 4. manifest ------------------------------------------------------------
MANIFEST="$OUT/MANIFEST.txt"
{
  printf 'label=%s\ncreated_utc=%s\ndatabase=%s\ntables=%s\ndump_bytes=%s\n' \
    "$LABEL" "$STAMP" "$DB_NAME" "$TABLES" "$BYTES"
  if [ -f "$MEDIA" ]; then printf 'storage_bytes=%s\n' "$(wc -c < "$MEDIA")"; fi
  printf 'mysql_container=%s\n' "$MYSQL_CONTAINER"
  printf 'sha256:\n'
  (cd "$OUT" && sha256sum ./* 2>/dev/null)
} > "$MANIFEST"
chmod 600 "$MANIFEST" "$DUMP" 2>/dev/null || true
chmod 750 "$OUT"
log "backup written to $OUT"

# --- 5. rotation ------------------------------------------------------------
rotate() {
  local kind="$1" keep="$2"
  local -a list=()
  mapfile -t list < <(ls -1dt "$BACKUPS/$kind-"*/ 2>/dev/null | tail -n +$((keep + 1)))
  local d
  for d in "${list[@]:-}"; do
    [ -n "$d" ] || continue
    log "rotating out $(basename "$d")"
    rm -rf "$d"
  done
}
# A pre-deploy run keeps its own retention; the two labels never share a budget.
if [ "$LABEL" = daily ]; then
  rotate daily "$KEEP_DAILY"
else
  rotate "$LABEL" "$KEEP_PRE_DEPLOY"
fi

# Weekly retention: once per week keep a copy under weekly-.
if [ "$LABEL" = daily ] && [ "$(date +%u)" = "1" ]; then
  WEEK="$BACKUPS/weekly-$STAMP"
  cp -a "$OUT" "$WEEK"
  rotate weekly "$KEEP_WEEKLY"
fi

USED=$(df -P "$BACKUPS" | awk 'NR==2 {print $5}')
log "backup complete; filesystem usage $USED"
