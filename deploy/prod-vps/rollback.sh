#!/usr/bin/env bash
# LUMEX — Phase 02 rollback (previous release + previous images).
# ---------------------------------------------------------------------------
# Usage:
#   sudo bash /opt/lumex/bin/rollback.sh [<rollback-tag-utc>]
#
# Restores, in this order:
#   * /opt/lumex/current -> the release that was live before the last deploy
#   * the images tagged lumex/{app,web}:rollback-<utc> by deploy.sh
#   * the app tier restarted against them, then validated
#
# It NEVER touches the database schema or business data, and never removes a
# volume. A database rollback is a deliberate, separate act: the dumps under
# /opt/lumex/backups are the input, and only the operator decides to use them.
# Migrations in this project are additive, so the previous application normally
# runs against the newer schema; that is the fast and safe path.
set -euo pipefail

LUMEX_ROOT=/opt/lumex
SHARED="$LUMEX_ROOT/shared"
RELEASES="$LUMEX_ROOT/releases"
CURRENT="$LUMEX_ROOT/current"
COMPOSE_FILE="$SHARED/compose.app.yaml"
STACK_ENV="$SHARED/stack.env"
PROJECT=lumex-app
GATEWAY_PORT="${LUMEX_GATEWAY_PORT:-8082}"
if [ -r "$STACK_ENV" ]; then
  _gp="$(sed -n 's/^LUMEX_GATEWAY_PORT=//p' "$STACK_ENV" | head -1)"
  if [ -n "$_gp" ]; then GATEWAY_PORT="$_gp"; fi
  unset _gp
fi

log() { printf '[lumex-rollback] %s\n' "$*"; }
die() { printf '[lumex-rollback] FATAL: %s\n' "$*" >&2; exit 1; }
[ "$(id -u)" = "0" ] || die "run as root: sudo bash $0 [<rollback-tag-utc>]"
dk() { docker "$@"; }

WANTED_TAG="${1:-}"
if [ -z "$WANTED_TAG" ]; then
  # Newest rollback tag the runtime account can still see. `|| true`: on a host
  # where no rollback image was ever tagged the pipeline must not abort here.
  WANTED_TAG="$(dk images --format '{{.Tag}}' lumex/app 2>/dev/null | sed -n 's/^rollback-//p' | head -1 || true)"
fi

CURRENT_TARGET=''
if [ -L "$CURRENT" ]; then CURRENT_TARGET="$(readlink -f "$CURRENT")"; fi

# Pick the target release: newest release that is not the currently live one.
# (`continue` rather than `&&` — a short-circuited test would end the loop with a
# non-zero status and `set -e` would abort before the clear error message below.)
TARGET=''
for d in $(ls -1dt "$RELEASES"/*/ 2>/dev/null); do
  r="$(readlink -f "$d")"
  [ "$r" != "$CURRENT_TARGET" ] || continue
  TARGET="$r"
  break
done
[ -n "$TARGET" ] || die "no alternative release found under $RELEASES"
log "target release: $(basename "$TARGET") ($(cat "$TARGET/REVISION" 2>/dev/null || echo unknown))"

# Restore the images the previous release was built from, when still available.
RESTORED_IMAGES=0
if [ -n "$WANTED_TAG" ]; then
  for kind in app web; do
    if dk image inspect "lumex/$kind:rollback-$WANTED_TAG" >/dev/null 2>&1; then
      dk tag "lumex/$kind:rollback-$WANTED_TAG" "lumex/$kind:prod"
      log "restored lumex/$kind:prod from rollback-$WANTED_TAG"
      RESTORED_IMAGES=1
    fi
  done
fi
[ "$RESTORED_IMAGES" = "1" ] || log "no rollback image tag matched — redeploying the target release instead"

RELEASE="$TARGET"
[ -f "$RELEASE/server/artisan" ] || die "target release tree is incomplete"
compose() { dk compose --env-file "$STACK_ENV" -f "$COMPOSE_FILE" -p "$PROJECT" --project-directory "$RELEASE" "$@"; }

# Rebuild is avoided when the restored image already exists; otherwise the target
# release's own fragments are used to rebuild, so the switch is still exact.
if [ "$RESTORED_IMAGES" != "1" ]; then
  compose build app web
fi

ln -sfn "$RELEASE" "$CURRENT.link" && mv -Tf "$CURRENT.link" "$CURRENT"
log "current -> $(basename "$RELEASE")"
compose up -d --remove-orphans
compose ps 2>/dev/null | head -10 || true

# Release-specific cache isolation: re-freeze the shared bootstrap caches from the
# rolled-back release so the frozen config/route/event cache matches the code that
# is now live (a plain symlink switch would otherwise leave the newer release's
# config.php in place). php-fpm re-requires these files per request, so no restart
# is needed once they are rewritten.
log "re-warming the production caches from the rollback release"
compose run --rm --no-deps --entrypoint /bin/bash app -c '
  set -euo pipefail
  cd /var/www/html
  php artisan config:cache >/dev/null
  php artisan route:cache  >/dev/null
  php artisan event:cache  >/dev/null
  php artisan view:cache   >/dev/null 2>&1 || true
' || die "cache re-warm failed after the rollback — inspect the target release"

ready=0
for i in $(seq 1 20); do
  if curl -fsS --max-time 5 "http://127.0.0.1:$GATEWAY_PORT/gateway-health" >/dev/null 2>&1; then ready=1; break; fi
  sleep 2
done
[ "$ready" = "1" ] || die "gateway still unhealthy after the rollback — inspect: sudo docker compose -f $COMPOSE_FILE -p $PROJECT logs --tail=80"

HEALTH="$(curl -fsS --max-time 15 "http://127.0.0.1:$GATEWAY_PORT/api/v1/health/ready" 2>&1 || true)"
printf '%s\n' "$HEALTH" | head -c 300; echo
printf '%s\n' "$HEALTH" | grep -q '"status":"ok"' || die "readiness is not ok after rollback"

# The host Nginx edge is release-independent (its fragments are installed by the
# deploy.sh public cutover and proxy to the fixed loopback gateway port), so a
# rollback never needs to touch it. Nothing here revalidates or reloads nginx.
log "rollback complete -> $(basename "$RELEASE")"
