#!/usr/bin/env bash
# LUMEX — Phase 02 application deployment (run as root, interactively).
# ---------------------------------------------------------------------------
# Usage:
#   sudo bash /opt/lumex/bin/deploy.sh <git-revision>            # deploy + gated public cutover
#   sudo bash /opt/lumex/bin/deploy.sh <git-revision> --no-init  # build/switch, no migrate
#
# What it does, in order, idempotently:
#   1. preflight: bootstrap artifacts present, Docker reachable, external network
#      and the existing MySQL/Redis containers healthy, no port collision;
#   2. fetch the exact revision from GitHub into /opt/lumex/releases/<rev>-<ts>
#      (a clean `git archive` export — no working tree, no git metadata shipped);
#   3. materialize the build context by installing the secret-free deployment
#      fragments from /opt/lumex/app into that release;
#   4. take a pre-deploy backup (database dump + configs) before anything changes;
#   5. build the app-tier images from locked dependencies (composer.lock /
#      package-lock.json), tag the previous images as rollback targets;
#   6. run release-init.sh in ONE one-shot container — additive migrations and
#      essential seeders exactly once per release, never from every service;
#   7. atomically switch /opt/lumex/current, `up -d` the app tier, validate;
#   8. on any failure: restore the previous symlink + images and report.
#
# Privilege model: root, invoked explicitly with `sudo` over an interactive ssh -t
# session. There is NO standing passwordless Docker grant anywhere: bootstrap.sh
# installs no sudoers rule, so arbitrary privileged Docker is impossible. The
# `lumexapp` account exists only as the numeric owner of the bind-mounted storage.
# Nothing prints a secret: the environment files are consumed by Docker itself.
# This script also performs the GATED public cutover (Coming Soon -> storefront)
# only after the loopback gateway is healthy and Laravel readiness returns ok.
set -euo pipefail

LUMEX_ROOT=/opt/lumex
APP_UID=10001
APP_GID=10001
SRC="$LUMEX_ROOT/app"
BIN="$LUMEX_ROOT/bin"
RELEASES="$LUMEX_ROOT/releases"
SHARED="$LUMEX_ROOT/shared"
BACKUPS="$LUMEX_ROOT/backups"
CURRENT="$LUMEX_ROOT/current"
COMPOSE_FILE="$SHARED/compose.app.yaml"
STACK_ENV="$SHARED/stack.env"
LARAVEL_ENV="$SHARED/laravel.env"
PROJECT=lumex-app
NETWORK=lumex-production_default
REPO_URL=https://github.com/improger963/Lumex.git
GATEWAY_PORT="${LUMEX_GATEWAY_PORT:-8082}"
# stack.env is authoritative for the published loopback port (bootstrap wrote it).
if [ -r "$STACK_ENV" ]; then
  _gp="$(sed -n 's/^LUMEX_GATEWAY_PORT=//p' "$STACK_ENV" | head -1)"
  if [ -n "$_gp" ]; then GATEWAY_PORT="$_gp"; fi
  unset _gp
fi
KEEP_RELEASES=5

# --- concurrency guard ------------------------------------------------------
# Two overlapping releases would race the atomic current-switch and the one-shot
# migrate/seeder, so only one deployment may run at a time. The lock is advisory,
# held on fd 9 for the life of the process, and released automatically on exit.
exec 9>"$LUMEX_ROOT/.deploy.lock"
flock -n 9 || { printf '[lumex-deploy] FATAL: another deployment is already running (lock: %s)\n' "$LUMEX_ROOT/.deploy.lock" >&2; exit 1; }

log() { printf '[lumex-deploy] %s\n' "$*"; }
die() { printf '[lumex-deploy] FATAL: %s\n' "$*" >&2; exit 1; }
[ "$(id -u)" = "0" ] || die "run as root: sudo bash $BIN/deploy.sh <release-sha> (no standing Docker grant exists)"

# Docker runs as root (this whole script is invoked via `sudo`). The bind-mounted
# storage paths are owned by uid/gid 10001 (lumexapp), which is also the user the
# application image runs as, so container writes land with the right numeric owner
# regardless of who starts the daemon. There is no sudoers rule and no service
# account docker membership.
dk() { docker "$@"; }
compose() { dk compose --env-file "$STACK_ENV" -f "$COMPOSE_FILE" -p "$PROJECT" --project-directory "$RELEASE" "$@"; }

TARGET_REV="${1:-}"
INIT=1
# Every optional guard below uses `if` rather than an `&&` list: with `set -e`, a
# standalone short-circuited test aborts the script on the very first deploy.
if [ "${2:-}" = "--no-init" ]; then INIT=0; fi
case "$TARGET_REV" in
  ''|-h|--help) die "usage: $0 <git-revision> [--no-init]";;
esac
[[ "$TARGET_REV" =~ ^[0-9a-f]{7,40}$ ]] || die "revision must be a full or short commit sha"

# --- 1. preflight -----------------------------------------------------------
[ -r "$COMPOSE_FILE" ] || die "missing $COMPOSE_FILE — run sudo bash $SRC/bootstrap.sh first"
[ -r "$STACK_ENV" ]    || die "missing $STACK_ENV — run bootstrap.sh first"
[ -r "$LARAVEL_ENV" ]  || die "missing $LARAVEL_ENV — run bootstrap.sh first"
[ -r "$SRC/release-init.sh" ] || die "missing $SRC/release-init.sh"
# The daemon must be reachable by the root running this script; no sudoers grant
# is used anywhere in this stack.
dk info >/dev/null 2>&1 || die "docker is not reachable as root — is the daemon running?"
dk network inspect "$NETWORK" >/dev/null 2>&1 || die "external network $NETWORK not present — the existing data tier must be up"
for c in lumex-production-mysql-1 lumex-production-redis-1; do
  state="$(dk inspect -f '{{.State.Status}}' "$c" 2>/dev/null || echo missing)"
  [ "$state" = "running" ] || die "existing infrastructure container $c is '$state'"
  log "$c is running (left untouched)"
done
# A redeploy legitimately reuses the loopback port that the CURRENT release's web
# gateway already publishes; `compose up -d` stops and recreates that container, so
# our own stack must not be treated as a collision. Only a FOREIGN publisher is a
# real conflict. The prior form (`grep ":$GATEWAY_PORT->"` on all containers, plus an
# unconditional ss probe) failed every redeploy by detecting the stack's own port.
_web_owning="$(dk ps --format '{{.Names}} {{.Ports}}' | grep -E '^lumex-app-web-' | grep -c ":$GATEWAY_PORT->" || true)"
if dk ps --format '{{.Names}} {{.Ports}}' | grep ":$GATEWAY_PORT->" | grep -vq '^lumex-app-web-'; then
  die "a container outside the lumex-app stack already publishes $GATEWAY_PORT"
fi
# Probe the raw socket only when our own gateway is not the listener, so a
# legitimate redeploy does not false-positive on docker-proxy holding 8082.
if [ "${_web_owning:-0}" = "0" ] && (ss -ltn 2>/dev/null | grep -q "127.0.0.1:$GATEWAY_PORT "); then
  die "loopback port $GATEWAY_PORT is held by a non-LUMEX process"
fi
mkdir -p "$RELEASES" "$BACKUPS"

# --- 2. fetch the exact revision --------------------------------------------
MIRROR="$SRC/mirror.git"
if [ ! -d "$MIRROR" ]; then
  log "creating the object cache"
  git clone --bare --quiet "$REPO_URL" "$MIRROR"
fi
git --git-dir="$MIRROR" fetch --quiet --prune origin '+refs/heads/*:refs/heads/*' || die "git fetch failed"
SHA="$(git --git-dir="$MIRROR" rev-parse --verify "${TARGET_REV}^{commit}" 2>/dev/null)" \
  || die "revision ${TARGET_REV} is not present in $REPO_URL"
git --git-dir="$MIRROR" cat-file -e "${SHA}^{commit}" || die "object ${SHA} missing"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
RELEASE="$RELEASES/${SHA:0:12}-$TS"
log "release $RELEASE (${SHA})"

install -d -m 2750 "$RELEASE"
git --git-dir="$MIRROR" archive --format=tar "$SHA" | tar -x -C "$RELEASE"
[ -f "$RELEASE/server/artisan" ] || die "checkout does not look like the LUMEX repository"
printf '%s\n' "$SHA" > "$RELEASE/REVISION"
# The build context is read by the runtime account when the Docker CLI packs it.
chgrp -R lumexapp "$RELEASE" 2>/dev/null || true
chmod -R g+rX,o-rwx "$RELEASE" 2>/dev/null || true

# --- 3. materialize the build context --------------------------------------
install -d -m 2750 "$RELEASE/deploy/prod-vps"
for f in gateway.conf Dockerfile.app Dockerfile.web www-lumex.conf entrypoint.sh release-init.sh \
         laravel.env.template host-lumex-edge.conf host-lumex-maps.conf \
         host-lumex-ratelimit.conf compose.app.yaml; do
  if [ -r "$SRC/$f" ]; then install -m 644 "$SRC/$f" "$RELEASE/deploy/prod-vps/$f"; fi
done
find "$RELEASE" -maxdepth 3 -name '.env' -delete 2>/dev/null || true
log "build context prepared"

PREVIOUS_IMAGES_TAGGED=0
tag_previous_images() {
  if dk image inspect lumex/app:prod >/dev/null 2>&1; then
    dk tag lumex/app:prod "lumex/app:rollback-$TS"
    PREVIOUS_IMAGES_TAGGED=1
    log "current app image retained as lumex/app:rollback-${TS}"
  fi
  if dk image inspect lumex/web:prod >/dev/null 2>&1; then
    dk tag lumex/web:prod "lumex/web:rollback-$TS"
  fi
}

PREVIOUS_RELEASE=''
if [ -L "$CURRENT" ]; then PREVIOUS_RELEASE="$(readlink -f "$CURRENT")"; fi
NEW_RELEASE="$RELEASE"

cleanup_release() {
  if [ -n "${RELEASE:-}" ] && [ -d "${RELEASE:-}" ]; then rm -rf "$RELEASE"; fi
}

# Puts the live state back exactly as it was found: the previous release symlink
# and the images that were tagged `:rollback-<ts>` before this build replaced
# `:prod`. Never called when there is no previous release (a first deploy simply
# stops the half-started stack). It never touches the database or a volume.
restore_previous_state() {
  if [ -z "$PREVIOUS_RELEASE" ]; then
    compose down --remove-orphans >/dev/null 2>&1 || true
    log "no previous release existed — the half-started stack was stopped"
    return 0
  fi
  log "restoring $PREVIOUS_RELEASE and its images"
  if [ "$PREVIOUS_IMAGES_TAGGED" = "1" ]; then
    dk tag "lumex/app:rollback-$TS" lumex/app:prod >/dev/null 2>&1 || true
    dk tag "lumex/web:rollback-$TS" lumex/web:prod >/dev/null 2>&1 || true
  fi
  ln -sfn "$PREVIOUS_RELEASE" "$CURRENT.link" && mv -Tf "$CURRENT.link" "$CURRENT"
  RELEASE="$PREVIOUS_RELEASE"
  compose up -d --remove-orphans >/dev/null 2>&1 || true
  RELEASE="$NEW_RELEASE"
}

# --- gated public cutover (Coming Soon -> storefront) -----------------------
# Reached ONLY after the loopback gateway is healthy and Laravel readiness is ok,
# so the public site is never pointed at a broken backend. The edit is atomic and
# reversible: install the edge fragments, rewrite the vhost, validate with
# `nginx -t`; on ANY failure restore the original vhost, remove the fragments this
# step added and reload — leaving the exact previous (Coming Soon) serving state.
# bootstrap.sh deliberately never touches /etc/nginx; this is the only switch.
NGINX_VHOST=/etc/nginx/sites-available/lumex.am
NGINX_SNIPPET=/etc/nginx/snippets/lumex-app-proxy.conf
NGINX_MAPS=/etc/nginx/conf.d/90-lumex-app-maps.conf
NGINX_ZONE=/etc/nginx/conf.d/90-lumex-ratelimit.conf
EDGE_TAG='# LUMEX-MANAGED-EDGE'

cutover_revert() {
  if [ -f "$NGINX_VHOST.pre-lumex.bak" ]; then cp -a "$NGINX_VHOST.pre-lumex.bak" "$NGINX_VHOST"; fi
  if [ "${MAPS_ADDED:-0}" = "1" ]; then rm -f "$NGINX_MAPS"; fi
  if [ "${ZONE_ADDED:-0}" = "1" ]; then rm -f "$NGINX_ZONE"; fi
  if [ "${SNIPPET_ADDED:-0}" = "1" ]; then rm -f "$NGINX_SNIPPET"; fi
  nginx -t >/dev/null 2>&1 && systemctl reload nginx || true
}

perform_cutover() {
  [ "$(id -u)" = "0" ] || die "cutover must run as root"
  [ -r "$NGINX_VHOST" ] || die "nginx vhost $NGINX_VHOST not found — cannot cut over"
  if grep -qF "$EDGE_TAG" "$NGINX_VHOST" 2>/dev/null; then
    log "public cutover already applied — vhost left unchanged"
    return 0
  fi
  install -d /etc/nginx/snippets
  [ -f "$NGINX_VHOST.pre-lumex.bak" ] || cp -a "$NGINX_VHOST" "$NGINX_VHOST.pre-lumex.bak"

  if [ ! -e "$NGINX_SNIPPET" ]; then install -m 644 "$SRC/host-lumex-edge.conf" "$NGINX_SNIPPET"; SNIPPET_ADDED=1; else SNIPPET_ADDED=0; fi
  if [ ! -e "$NGINX_MAPS" ]; then install -m 644 "$SRC/host-lumex-maps.conf" "$NGINX_MAPS"; MAPS_ADDED=1; else MAPS_ADDED=0; fi
  if [ ! -e "$NGINX_ZONE" ]; then install -m 644 "$SRC/host-lumex-ratelimit.conf" "$NGINX_ZONE"; ZONE_ADDED=1; else ZONE_ADDED=0; fi

  # Rewrite the Coming Soon catch-all (location / { try_files $uri $uri/ =404; })
  # into a gateway proxy, and include the server-context edge fragment right after
  # `index index.html;`. Both anchors are unique to the HTTPS block of this vhost.
  if ! GATEWAY_PORT="$GATEWAY_PORT" awk '
    {
      if (!didInclude && $0 ~ /^[ \t]*index[ \t]+index\.html[ \t]*;/) {
        print
        print "    " TAG
        print "    include snippets/lumex-app-proxy.conf;"
        didInclude = 1
        next
      }
      if (!didProxy && $0 ~ /try_files[ \t]+\$uri[ \t]+\$uri\/[ \t]+=404;/) {
        print "        set $lumex_gateway 127.0.0.1:" ENVIRON["GATEWAY_PORT"] ";"
        print "        proxy_http_version 1.1;"
        print "        proxy_set_header Host              $host;"
        print "        proxy_set_header X-Real-IP         $remote_addr;"
        print "        proxy_set_header X-Forwarded-For   $remote_addr;"
        print "        proxy_set_header X-Forwarded-Proto $scheme;"
        print "        proxy_set_header X-Forwarded-Host  $host;"
        print "        proxy_read_timeout 60s;"
        print "        proxy_pass http://$lumex_gateway;"
        didProxy = 1
        next
      }
      print
    }
    END { if (!didInclude || !didProxy) exit 3 }
  ' TAG="$EDGE_TAG" "$NGINX_VHOST" > "$NGINX_VHOST.lumex.tmp"; then
    rm -f "$NGINX_VHOST.lumex.tmp"
    cutover_revert
    die "could not rewrite the vhost storefront block — the previous (Coming Soon) state is intact"
  fi
  mv "$NGINX_VHOST.lumex.tmp" "$NGINX_VHOST"

  if ! nginx -t >/dev/null 2>&1; then
    nginx -t 2>&1 | tail -5 | sed 's/^/[lumex-deploy][nginx] /' >&2 || true
    cutover_revert
    die "nginx configuration test failed after cutover — reverted to the previous (Coming Soon) serving state"
  fi
  systemctl reload nginx
  log "public cutover complete — lumex.am now serves the storefront (Coming Soon preserved at $NGINX_VHOST.pre-lumex.bak)"
}

# --- 4. pre-deploy backup --------------------------------------------------
log "taking a pre-deploy backup"
bash "$BIN/backup.sh" --label pre-deploy || die "pre-deploy backup failed — refusing to continue"

# --- 5. build --------------------------------------------------------------
tag_previous_images
log "building the application image (composer install --no-dev from composer.lock)"
compose build app
log "building the web gateway image (npm ci from package-lock.json, production Vite build)"
compose build web
# Validate the gateway configuration inside the image that will serve it: a broken
# nginx file must fail here, not after the release switch. `docker run` is used
# deliberately instead of `compose run web`: the web service PUBLISHES the loopback
# gateway port, so while the previous release is still live a second container on
# that port would fail to bind and abort a perfectly good deployment.
dk run --rm --entrypoint nginx lumex/web:prod -t >/dev/null 2>&1 \
  || { cleanup_release; die "the internal gateway configuration is invalid — previous release is still live"; }

# --- 6. migrate + seed, exactly once ---------------------------------------
if [ "$INIT" = "1" ]; then
  # The private cache backend must already answer: CACHE_STORE=redis, so seeding
  # and cache warming inside the one-shot container connect to it. The durable
  # MySQL/Redis belong to the existing data tier and are already running.
  log "starting the private cache backend for the initialization run"
  compose up -d redis-cache >/dev/null
  log "running release initialization in a single one-shot container"
  # `--profile batch` is a GLOBAL compose flag: it must precede the subcommand, so
  # it is passed to the compose() wrapper (which places global flags before "$@")
  # rather than after `run` — the latter is not a valid `run` option and the
  # profile-gated `migrate` service would be invisible to the invocation.
  compose --profile batch run --rm --no-deps \
    -v "$SRC/release-init.sh:/opt/lumex/release-init.sh:ro" \
    --entrypoint /bin/bash migrate /opt/lumex/release-init.sh \
    || { cleanup_release; die "release initialization failed — previous release is still live"; }
fi

# --- 7. atomic switch + start ---------------------------------------------
ln -sfn "$RELEASE" "$CURRENT.link" && mv -Tf "$CURRENT.link" "$CURRENT"
log "current -> $RELEASE"
compose up -d --remove-orphans
log "waiting for the gateway"
ready=0
for i in $(seq 1 30); do
  if curl -fsS --max-time 5 "http://127.0.0.1:$GATEWAY_PORT/gateway-health" >/dev/null 2>&1; then ready=1; break; fi
  sleep 2
done
[ "$ready" = "1" ] || { restore_previous_state; die "gateway did not become healthy — the previous release is live again (or the stack was stopped on a first deploy); inspect: sudo docker logs --tail=80 lumex-app-web-1"; }

health="$(curl -fsS --max-time 15 "http://127.0.0.1:$GATEWAY_PORT/api/v1/health/ready" 2>&1 || true)"
printf '%s\n' "$health" | head -c 400; echo
if ! printf '%s\n' "$health" | grep -q '"status":"ok"'; then
  restore_previous_state
  die "readiness is not ok — the previous release was restored (Coming Soon still live); inspect: sudo docker compose --env-file $STACK_ENV -f $COMPOSE_FILE -p $PROJECT logs --tail=80 app"
fi

# --- 7b. gated public cutover ---------------------------------------------
# Reached only here, after the gateway is healthy and Laravel readiness is ok.
perform_cutover

# --- 8. housekeeping -------------------------------------------------------
# The guards use `continue` rather than `&&`: under `set -e` a short-circuited
# test in the last iteration would abort the script right after a successful
# deployment. The current release and the previous one are never pruned.
mapfile -t old < <(ls -1dt "$RELEASES"/*/ 2>/dev/null | tail -n +$((KEEP_RELEASES + 1)))
for d in "${old[@]:-}"; do
  [ -n "$d" ] || continue
  [ "$(readlink -f "$d")" != "$PREVIOUS_RELEASE" ] || continue
  rm -rf "$d"
done
dk image prune -f --filter label=maintainer=lumex >/dev/null 2>&1 || dk builder prune -f >/dev/null 2>&1 || true
compose images 2>/dev/null | head -8 || true

log "deployed ${SHA} to $RELEASE"
log "status:  sudo docker compose --env-file $STACK_ENV -f $COMPOSE_FILE -p $PROJECT --project-directory $CURRENT ps"
log "rollback: sudo bash $BIN/rollback.sh"
log "admin:    sudo bash $BIN/admin-create.sh admin@lumex.am"
