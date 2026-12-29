#!/usr/bin/env bash
# LUMEX — Phase 02 app-tier container entrypoint (deployment-owned copy).
#
# This is deploy/docker/entrypoint.sh with the two opt-outs this topology needs,
# shipped as a deployment fragment on purpose: the release tree is exported from a
# published git revision, so the application deployment must not depend on an
# uncommitted repository change to be correct. deploy/prod-vps/Dockerfile.app
# copies THIS file.
#
# Responsibilities (idempotent, safe to run on every boot):
#   1. Wait for MySQL + Redis (+ the optional cache Redis) to accept connections.
#   2. Optionally fix ownership / create the public storage symlink.
#   3. Optionally run additive migrations.
#   4. Optionally warm the production caches.
#   5. exec the CMD.
#
# In the Phase 02 app tier every optional step is switched OFF (LUMEX_SKIP_*),
# because five services share one image and two bind mounts: migrations and cache
# warming belong to exactly one one-shot container owned by the release
# initializer, and a non-root container cannot chown.
#
# It NEVER deletes data and NEVER runs destructive artisan commands.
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
  # The disposable cache Redis may run on its own host; the cache store is
  # non-fatal at boot, so only warn when it is unreachable.
  if [ -n "${REDIS_CACHE_HOST:-}" ]; then
    wait_for "Cache Redis" "${REDIS_CACHE_HOST}" "${REDIS_CACHE_PORT:-6379}" 5 \
      || log "WARN: cache Redis not reachable yet — cache writes will retry at runtime"
  fi
}

# --- 2. permissions on persistent paths --------------------------------------
# Only valid for a root-booted pool. Here the runtime user is uid 10001 and the
# deployment establishes ownership, so the attempt would only add boot noise.
if [ "${LUMEX_SKIP_CHOWN:-0}" != "1" ]; then
  chown -R www-data:www-data storage bootstrap/cache 2>/dev/null || true
fi

# --- 3. public storage symlink -----------------------------------------------
# Media is served by the internal gateway straight from storage/app/public, so the
# symlink is not part of the production serving path; skip it rather than race five
# containers writing into the same tree.
[ "${LUMEX_SKIP_LINK:-0}" = "1" ] || php artisan storage:link --force >/dev/null 2>&1 || true

# --- 4. additive migrations (opt-out via LUMEX_SKIP_MIGRATE=1) ---------------
if [ "${LUMEX_SKIP_MIGRATE:-0}" != "1" ]; then
  log "running additive migrations (php artisan migrate --force)"
  php artisan migrate --force
fi

# --- 5. caches ---------------------------------------------------------------
# Every PHP-tier service of this stack shares one bootstrap/cache volume, so warming
# the caches from each of them boots concurrently and races on the same files. The
# release initializer warms them exactly once; the long-running services start with
# LUMEX_SKIP_CACHES=1.
if [ "${LUMEX_SKIP_CACHES:-0}" != "1" ]; then
  php artisan config:cache
  php artisan route:cache
  php artisan event:cache
  php artisan view:cache 2>/dev/null || true
fi

log "ready"

exec "$@"
