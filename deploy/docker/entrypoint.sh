#!/usr/bin/env bash
# LUMEX backend container entrypoint.
#
# Responsibilities (idempotent, safe to re-run on every boot):
#   1. Wait for MySQL + Redis to accept connections (bounded).
#   2. Fix ownership on the persistent media volume.
#   3. Ensure a storage:link exists for public media.
#   4. Run ADDITIVE migrations only (never migrate:fresh / db:wipe / rollback).
#   5. Warm production caches.
#
# It NEVER deletes data and NEVER runs destructive artisan commands. Migration
# failures abort the boot (so a bad release does not silently serve traffic) —
# pair with the deploy.sh pre-migration backup for rollback.
set -euo pipefail

APP_DIR="${APP_DIR:-/var/www/html}"
cd "$APP_DIR"

log() { printf '[lumex-entrypoint] %s\n' "$*"; }

# --- 1. wait for dependencies -------------------------------------------------
wait_for() {
  local name="$1" host="$2" port="$3" tries="${4:-30}"
  local i=0
  while [ "$i" -lt "$tries" ]; do
    if (exec 3<>"/dev/tcp/${host}/${port}") 2>/dev/null; then
      exec 3>&- 3<&- || true
      log "${name} reachable (${host}:${port})"
      return 0
    fi
    i=$((i + 1)); sleep 2
  done
  log "FATAL: ${name} not reachable at ${host}:${port} after ${tries} tries"
  return 1
}

[ "${LUMEX_SKIP_WAIT:-0}" = "1" ] || {
  wait_for "MySQL" "${DB_HOST:-mysql}" "${DB_PORT:-3306}"
  wait_for "Redis" "${REDIS_HOST:-redis}" "${REDIS_PORT:-6379}"
  # Audit F06: the disposable cache Redis may run on its own host; the cache
  # store is non-fatal at boot, so only warn when it is unreachable.
  if [ -n "${REDIS_CACHE_HOST:-}" ]; then
    wait_for "Cache Redis" "${REDIS_CACHE_HOST}" "${REDIS_CACHE_PORT:-6379}" 5 \
      || log "WARN: cache Redis not reachable yet — cache writes will retry at runtime"
  fi
}

# --- 2. permissions on persistent paths --------------------------------------
# Opt-in only for topologies where the runtime user is unprivileged and ownership
# is established by the deployment (deploy/prod-vps): a non-root container cannot
# chown, and the attempt would only add noise to the boot log.
if [ "${LUMEX_SKIP_CHOWN:-0}" != "1" ]; then
  chown -R www-data:www-data storage bootstrap/cache 2>/dev/null || true
fi

# --- 3. public storage symlink -----------------------------------------------
[ "${LUMEX_SKIP_LINK:-0}" = "1" ] || php artisan storage:link --force >/dev/null 2>&1 || true

# --- 4. additive migrations (opt-out via LUMEX_SKIP_MIGRATE=1) ---------------
if [ "${LUMEX_SKIP_MIGRATE:-0}" != "1" ]; then
  log "running additive migrations (php artisan migrate --force)"
  php artisan migrate --force
fi

# --- 5. caches ---------------------------------------------------------------
# Every PHP-tier service of a multi-container stack shares one bootstrap/cache
# volume, so warming the caches from each of them boots concurrently and races on
# the same files. The deployment warms them exactly once and starts the long
# running services with LUMEX_SKIP_CACHES=1.
if [ "${LUMEX_SKIP_CACHES:-0}" != "1" ]; then
  php artisan config:cache
  php artisan route:cache
  php artisan event:cache
  php artisan view:cache 2>/dev/null || true
fi

log "ready"

# Drop privileges are handled by the php-fpm master (www-data pool). exec CMD.
exec "$@"
