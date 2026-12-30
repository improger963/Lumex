#!/usr/bin/env bash
# LUMEX — one-time privileged INFRASTRUCTURE bootstrap (run ONCE as root on the VPS).
# ---------------------------------------------------------------------------
# Idempotent: re-running changes nothing that is already in place and never
# overwrites an existing secret, configuration or release.
#
# SCOPE — INFRASTRUCTURE ONLY. This script deliberately does NOT touch the public
# web server and does NOT grant the operator any standing Docker privilege. The
# public cutover (switching lumex.am from the Coming Soon page to the storefront)
# lives in deploy.sh and happens ONLY after the freshly built gateway passes its
# loopback health probe and Laravel's MySQL/Redis readiness returns ok. Running
# this script therefore leaves the existing Coming Soon site completely intact.
#
# What it does
#   1. creates the runtime service account `lumexapp` (uid/gid 10001, locked
#      password, nologin shell) purely so the bind-mounted persistent storage has
#      a real host owner matching the container uid. It is NOT added to the docker
#      group and receives NO sudo grant; every docker command in this stack is run
#      by root, invoked explicitly and interactively over `ssh -t`.
#   2. provisions /opt/lumex/{releases,shared,backups,bin,app} and the COMPLETE
#      Laravel storage tree with ownership + modes that let the container uid write
#      and the gateway serve PUBLIC media, while private documents stay protected.
#   3. generates the production Laravel environment ONCE from the secret-free
#      template, reusing the MySQL/Redis credentials the data tier was created
#      with — no secret is ever echoed, logged or placed on a command line.
#   4. installs the app-tier compose file and the deployment scripts.
#   5. installs and enables the daily backup service + timer (running as root), and
#      host logrotate rules so the persistent application logs stay bounded.
#   6. archives nothing in /etc/nginx because it never modifies it.
#
# It does NOT: install or upgrade packages, change SSH authentication, create any
# sudoers rule, stop or recreate the MySQL / Redis / Portainer / phpMyAdmin
# containers, edit the public Nginx vhost, or reboot.
set -euo pipefail
umask 077

LUMEX_ROOT=/opt/lumex
SRC="$LUMEX_ROOT/app"
BIN="$LUMEX_ROOT/bin"
APP_UID=10001
APP_GID=10001
INFRA_ENV="$LUMEX_ROOT/infra/.env"
SHARED="$LUMEX_ROOT/shared"
LARAVEL_ENV="$SHARED/laravel.env"
STACK_ENV="$SHARED/stack.env"
COMPOSE_LINK="$SHARED/compose.app.yaml"
STORAGE="$SHARED/storage"
BOOTSTRAP_CACHE="$SHARED/bootstrap-cache"
LOGROTATE=/etc/logrotate.d/lumex-app
GATEWAY_PORT="${LUMEX_GATEWAY_PORT:-8082}"

[ "$(id -u)" = "0" ] || { echo "run as root: sudo bash $SRC/bootstrap.sh" >&2; exit 1; }
log() { printf '[lumex-bootstrap] %s\n' "$*"; }
die() { printf '[lumex-bootstrap] FATAL: %s\n' "$*" >&2; exit 1; }

for f in bootstrap.sh deploy.sh rollback.sh backup.sh admin-create.sh release-init.sh entrypoint.sh \
         compose.app.yaml laravel.env.template host-lumex-edge.conf host-lumex-maps.conf \
         host-lumex-ratelimit.conf gateway.conf Dockerfile.app Dockerfile.web www-lumex.conf; do
  [ -r "$SRC/$f" ] || die "missing artifact $SRC/$f (upload deploy/prod-vps/* first)"
done
[ -r "$INFRA_ENV" ] || die "missing $INFRA_ENV — existing data-tier credentials are required"

# --- 1. service account (ownership only — NO docker group, NO sudoers) --------
if ! id lumexapp >/dev/null 2>&1; then
  getent group "$APP_GID" >/dev/null || groupadd --gid "$APP_GID" lumexapp
  useradd --uid "$APP_UID" --gid "$APP_GID" --home-dir "$LUMEX_ROOT" \
          --shell /usr/sbin/nologin --comment "LUMEX container runtime" lumexapp
  log "created the locked service account lumexapp ($APP_UID:$APP_GID) — file owner only"
else
  log "user lumexapp already present — untouched"
fi

# --- 2. directory scaffold + COMPLETE Laravel storage tree --------------------
install -d -m 2750 "$LUMEX_ROOT" \
  "$LUMEX_ROOT/releases" "$SHARED" "$LUMEX_ROOT/backups" "$BIN" "$SRC"
install -d -m 700 -o "$APP_UID" -g "$APP_GID" "$LUMEX_ROOT/.docker"
for d in "$LUMEX_ROOT" "$LUMEX_ROOT/releases" "$SHARED" "$LUMEX_ROOT/backups" "$BIN" "$SRC"; do
  chown lumex:lumex "$d"
  chmod 2750 "$d"
done
[ -d "$LUMEX_ROOT/infra" ] && chown lumex:lumex "$LUMEX_ROOT/infra" 2>/dev/null || true

# Every directory Laravel's framework + filesystem layer expects, created BEFORE
# anything is bind-mounted, so a fresh release never boots against a missing path.
install -d -o "$APP_UID" -g "$APP_GID" \
  "$STORAGE/app/public" "$STORAGE/app/private" "$STORAGE/app/tmp" \
  "$STORAGE/framework/cache/data" "$STORAGE/framework/sessions" \
  "$STORAGE/framework/views" "$STORAGE/framework/testing" \
  "$STORAGE/logs" "$BOOTSTRAP_CACHE"
chown -R "$APP_UID:$APP_GID" "$STORAGE" "$BOOTSTRAP_CACHE"

# Modes: the gateway serves /storage/ straight from app/public, so the ancestor
# chain and app/public are group/other TRAVERSABLE+READABLE (o+rx), while private
# documents, framework internals, logs and the config cache are NOT world-readable.
chmod 2775 "$STORAGE" "$STORAGE/app" "$STORAGE/app/public"   # public media served by nginx workers
chmod 2770 "$STORAGE/app/private" "$STORAGE/app/tmp"         # never world-readable
chmod 2770 "$STORAGE/framework" "$STORAGE/framework/cache" \
         "$STORAGE/framework/cache/data" "$STORAGE/framework/sessions" \
         "$STORAGE/framework/views" "$STORAGE/framework/testing"
chmod 2770 "$STORAGE/logs" "$BOOTSTRAP_CACHE"
log "storage tree ready (public media readable, private/framework/cache protected, all uid $APP_UID)"

# --- 3. production environment (generated exactly once) ----------------------
if [ -s "$LARAVEL_ENV" ]; then
  log "$LARAVEL_ENV exists — not regenerated"
else
  DB_NAME="$(sed -n 's/^MYSQL_DATABASE=//p' "$INFRA_ENV" | head -1 | tr -d '"')"
  DB_USER="$(sed -n 's/^MYSQL_USER=//p' "$INFRA_ENV" | head -1 | tr -d '"')"
  DB_PASS="$(sed -n 's/^MYSQL_PASSWORD=//p' "$INFRA_ENV" | head -1 | tr -d '"')"
  REDIS_PASS="$(sed -n 's/^REDIS_PASSWORD=//p' "$INFRA_ENV" | head -1 | tr -d '"')"
  { [ -n "$DB_NAME" ] && [ -n "$DB_USER" ] && [ -n "$DB_PASS" ]; } \
    || die "cannot read the existing MySQL credentials from $INFRA_ENV"
  [ -n "$REDIS_PASS" ] || die "cannot read the existing Redis password from $INFRA_ENV"

  APP_KEY="base64:$(openssl rand -base64 32)"
  REVERB_ID="app$(openssl rand -hex 6)"
  REVERB_KEY="$(openssl rand -hex 16)"
  REVERB_SECRET="$(openssl rand -hex 24)"

  # Substitution happens inside awk reading values from its environment: no
  # secret ever appears in the command line, process list or shell history.
  APP_KEY="$APP_KEY" DB_NAME="$DB_NAME" DB_USER="$DB_USER" DB_PASS="$DB_PASS" \
  REDIS_PASS="$REDIS_PASS" REVERB_ID="$REVERB_ID" REVERB_KEY="$REVERB_KEY" \
  REVERB_SECRET="$REVERB_SECRET" awk '
    {
      if ($0 ~ /^APP_KEY=/)          { print "APP_KEY=" ENVIRON["APP_KEY"]; next }
      if ($0 ~ /^DB_DATABASE=/)      { print "DB_DATABASE=" ENVIRON["DB_NAME"]; next }
      if ($0 ~ /^DB_USERNAME=/)      { print "DB_USERNAME=" ENVIRON["DB_USER"]; next }
      if ($0 ~ /^DB_PASSWORD=/)      { print "DB_PASSWORD=" ENVIRON["DB_PASS"]; next }
      if ($0 ~ /^REDIS_PASSWORD=/)   { print "REDIS_PASSWORD=" ENVIRON["REDIS_PASS"]; next }
      if ($0 ~ /^REVERB_APP_ID=/)    { print "REVERB_APP_ID=" ENVIRON["REVERB_ID"]; next }
      if ($0 ~ /^REVERB_APP_KEY=/)   { print "REVERB_APP_KEY=" ENVIRON["REVERB_KEY"]; next }
      if ($0 ~ /^REVERB_APP_SECRET=/){ print "REVERB_APP_SECRET=" ENVIRON["REVERB_SECRET"]; next }
      print
    }' "$SRC/laravel.env.template" > "$LARAVEL_ENV"
  unset APP_KEY DB_NAME DB_USER DB_PASS REDIS_PASS REVERB_ID REVERB_KEY REVERB_SECRET

  if grep -q '__SET_BY_BOOTSTRAP__' "$LARAVEL_ENV"; then
    die "unfilled marker in laravel.env"
  fi
  chmod 640 "$LARAVEL_ENV"
  chown "root:$APP_GID" "$LARAVEL_ENV"
  log "generated $LARAVEL_ENV (mode 640, root:lumexapp)"
fi

if [ ! -s "$STACK_ENV" ]; then
  REDIS_PASS="$(sed -n 's/^REDIS_PASSWORD=//p' "$LARAVEL_ENV" | head -1)"
  REVERB_KEY="$(sed -n 's/^REVERB_APP_KEY=//p' "$LARAVEL_ENV" | head -1)"
  {
    printf '# LUMEX app-tier compose interpolation values. Mode 0640, never committed.\n'
    printf '# Consumed by: docker compose --env-file /opt/lumex/shared/stack.env\n'
    printf 'REDIS_PASSWORD=%s\n' "$REDIS_PASS"
    printf 'LUMEX_GATEWAY_PORT=%s\n' "$GATEWAY_PORT"
    printf 'REDIS_CACHE_MAXMEMORY=96mb\n'
    printf 'LUMEX_SITE_URL=https://lumex.am\n'
    printf '# Public bundle values only. The API is same-origin, so the base stays empty\n'
    printf '# (the client appends /api/v1 itself — see client/src/services/http/client.ts).\n'
    printf 'VITE_API_BASE_URL=\n'
    printf 'LUMEX_REVERB_APP_KEY=%s\n' "$REVERB_KEY"
    printf 'LUMEX_REVERB_HOST=lumex.am\n'
    printf 'LUMEX_REVERB_PORT=443\n'
    printf 'LUMEX_REVERB_SCHEME=https\n'
  } > "$STACK_ENV"
  unset REDIS_PASS REVERB_KEY
  chmod 640 "$STACK_ENV"
  chown "root:$APP_GID" "$STACK_ENV"
  log "generated $STACK_ENV"
else
  log "$STACK_ENV already present — untouched"
fi

install -m 640 -o root -g "$APP_GID" "$SRC/compose.app.yaml" "$COMPOSE_LINK"
log "installed $COMPOSE_LINK"

# --- 4. scripts (no nginx, no sudoers) --------------------------------------
# The whole deployment runs as root, invoked interactively over ssh -t, so no
# standing sudo/docker grant is installed anywhere.
for f in deploy.sh rollback.sh backup.sh admin-create.sh; do
  install -m 750 -o root -g root "$SRC/$f" "$BIN/$f"
done
chgrp -R lumexapp "$SRC" 2>/dev/null || true
chmod -R g+rX "$SRC" 2>/dev/null || true
log "installed $BIN/{deploy,rollback,backup,admin-create}.sh (run with sudo)"

# --- 5. daily backup unit (runs as root — the only account with docker access) -
if [ ! -f /etc/systemd/system/lumex-backup.service ]; then
  cat > /etc/systemd/system/lumex-backup.service <<'EOS'
[Unit]
Description=LUMEX production database and media backup
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
User=root
Group=root
Nice=10
IOSchedulingClass=idle
UMask=0027
ExecStart=/opt/lumex/bin/backup.sh
EOS
  cat > /etc/systemd/system/lumex-backup.timer <<'EOS'
[Unit]
Description=Daily LUMEX database and media backup

[Timer]
OnCalendar=*-*-* 03:20:00
Timezone=Asia/Yerevan
Persistent=true
RandomizedDelaySec=300

[Install]
WantedBy=timers.target
EOS
  systemctl daemon-reload
  systemctl enable --now lumex-backup.timer
  log "installed and enabled lumex-backup.timer (03:20 Asia/Yerevan, Persistent=true, root)"
else
  log "backup unit already present — untouched"
fi

# --- 6. bounded application logs --------------------------------------------
if [ -x /usr/sbin/logrotate ] && [ -d /etc/logrotate.d ]; then
  if [ ! -f "$LOGROTATE" ]; then
    {
      printf '%s\n' \
        '# LUMEX — persistent application logs of the production app tier.' \
        '# copytruncate keeps php-fpm/queue/scheduler writers unblocked; the files' \
        '# live on a host bind mount, never inside an image layer.' \
        "$STORAGE/logs/laravel.log" \
        "$STORAGE/logs/laravel-*.log" \
        "$STORAGE/logs/lumex.jsonl" "{" \
        '    daily' \
        '    rotate 7' \
        '    maxsize 50M' \
        '    compress' \
        '    delaycompress' \
        '    missingok' \
        '    notifempty' \
        '    copytruncate' \
        '}'
    } > "$LOGROTATE"
    chmod 644 "$LOGROTATE"
    chown root:root "$LOGROTATE"
    log "installed $LOGROTATE (daily, rotate 7, maxsize 50M, copytruncate)"
  else
    log "$LOGROTATE already present — untouched"
  fi
else
  log "logrotate is not installed — skipping host log rotation (logs stay bounded via LOG_STACK=daily, LOG_DAILY_DAYS=7)"
fi

# --- 7. post-conditions ------------------------------------------------------
if [ -e "$LARAVEL_ENV" ]; then chmod 640 "$LARAVEL_ENV"; fi
if [ -e "$STACK_ENV" ]; then chmod 640 "$STACK_ENV"; fi
[ -s "$LARAVEL_ENV" ] || die "$LARAVEL_ENV missing after generation"
[ -s "$STACK_ENV" ]    || die "$STACK_ENV missing after generation"
log "infrastructure ready (Coming Soon still served; no nginx change, no sudo grant)"
log "public cutover happens automatically inside deploy.sh AFTER the app passes readiness."
log "run the deployment interactively (root) with:"
log "  ssh -t ... 'sudo bash $BIN/deploy.sh <release-sha>'"
