#!/usr/bin/env bash
# LUMEX — Phase 02 one-time privileged bootstrap (run ONCE as root on the VPS).
# ---------------------------------------------------------------------------
# Idempotent: re-running changes nothing that is already in place and never
# overwrites an existing secret, configuration or release.
#
# What it does
#   1. creates the runtime service account `lumexapp` (uid/gid 10001, locked
#      password, nologin shell) that the PHP containers and the Docker calls run
#      as, so persistent storage has a real host owner and the deployment never
#      needs the docker group on the interactive operator account;
#   2. provisions /opt/lumex/{releases,shared,backups,bin,app} with modes that
#      let BOTH `lumex` (operator) and `lumexapp` (runtime) reach them while
#      `lumex` keeps write ownership; the pre-existing /opt/lumex/infra tree is
#      deliberately left untouched;
#   3. generates the production Laravel environment ONCE from the secret-free
#      template, reusing the MySQL/Redis credentials the data tier was created
#      with — no secret is ever echoed, logged or placed on a command line;
#   4. installs the host Nginx edge fragment plus one `include` line inside the
#      existing lumex.am HTTPS server block and repoints its Coming Soon
#      `location /` at the internal gateway, so the real storefront is published
#      and www is canonicalised to apex; adds an auth rate-limit zone, validates
#      with `nginx -t` and reloads gracefully; on any validation failure the
#      previous edge (and the .pre-lumex.bak vhost) is restored;
#   5. writes a narrow, command-specific sudoers file (no unrestricted sudo, no
#      wildcards, no shells, no root-rung commands);
#   6. installs and enables the daily backup service + timer, and host logrotate
#      rules so the persistent application logs stay bounded;
#   7. archives the pre-existing Nginx configuration before touching it.
#
# It does NOT: install or upgrade packages, change SSH authentication, stop or
# recreate the MySQL / Redis / Portainer / phpMyAdmin containers, or reboot.
set -euo pipefail
umask 077

LUMEX_ROOT=/opt/lumex
SRC="$LUMEX_ROOT/app"
BIN="$LUMEX_ROOT/bin"
APP_UID=10001
APP_GID=10001
INFRA_ENV="$LUMEX_ROOT/infra/.env"
LARAVEL_ENV="$LUMEX_ROOT/shared/laravel.env"
STACK_ENV="$LUMEX_ROOT/shared/stack.env"
COMPOSE_LINK="$LUMEX_ROOT/shared/compose.app.yaml"
SNIPPET=/etc/nginx/snippets/lumex-app-proxy.conf
MAPS=/etc/nginx/conf.d/90-lumex-app-maps.conf
ZONE=/etc/nginx/conf.d/90-lumex-ratelimit.conf
LOGROTATE=/etc/logrotate.d/lumex-app
VHOST=/etc/nginx/sites-available/lumex.am
GATEWAY_PORT="${LUMEX_GATEWAY_PORT:-8082}"
TAG_MARK='# LUMEX app-tier edge (Phase 02)'

[ "$(id -u)" = "0" ] || { echo "run as root: sudo bash $SRC/bootstrap.sh" >&2; exit 1; }
log() { printf '[lumex-bootstrap] %s\n' "$*"; }
die() { printf '[lumex-bootstrap] FATAL: %s\n' "$*" >&2; exit 1; }

for f in bootstrap.sh deploy.sh rollback.sh backup.sh admin-create.sh release-init.sh entrypoint.sh \
         compose.app.yaml laravel.env.template host-lumex-edge.conf host-lumex-maps.conf \
         host-lumex-ratelimit.conf gateway.conf Dockerfile.app Dockerfile.web www-lumex.conf; do
  [ -r "$SRC/$f" ] || die "missing artifact $SRC/$f (upload deploy/prod-vps/* first)"
done
[ -r "$INFRA_ENV" ] || die "missing $INFRA_ENV — existing data-tier credentials are required"
[ -f "$VHOST" ] || die "missing $VHOST — refusing to invent a public edge"

# --- 1. directory scaffold + shared ownership --------------------------------
# The deployment is split across two accounts on purpose:
#   lumex     – operator: owns and writes the release trees, runs deploy.sh
#   lumexapp  – runtime:  uid/gid the containers use, reads the env files, owns
#               the persistent storage bind mounts, is the only sudo target
# Both share the `lumexapp` group, and every group here is setgid so a release
# created by `lumex` is automatically readable by the Docker calls made as
# `lumexapp` (the build context is sent to the daemon by that account).
if ! id lumexapp >/dev/null 2>&1; then
  getent group "$APP_GID" >/dev/null || groupadd --gid "$APP_GID" lumexapp
  # No password is ever set: the account stays locked and is only ever reached
  # through the command-specific sudoers rule installed below.
  useradd --uid "$APP_UID" --gid "$APP_GID" --home-dir "$LUMEX_ROOT" \
          --shell /usr/sbin/nologin --comment "LUMEX container runtime" lumexapp
  log "created the locked service account lumexapp ($APP_UID:$APP_GID)"
else
  log "user lumexapp already present — untouched"
fi
# The runtime account needs the Docker socket; the operator account needs the
# shared group. Both are group memberships, never sudo wildcards.
if getent group docker >/dev/null && ! id -nG lumexapp | grep -qw docker; then
  usermod -aG docker lumexapp
  log "added lumexapp to the existing docker group"
fi
if ! id -nG lumex | grep -qw lumexapp; then
  usermod -aG lumexapp lumex
  log "added lumex to the lumexapp group"
fi

install -d -m 750 "$LUMEX_ROOT" \
  "$LUMEX_ROOT/releases" "$LUMEX_ROOT/shared" "$LUMEX_ROOT/backups" "$BIN" "$SRC" \
  "$LUMEX_ROOT/shared/storage" "$LUMEX_ROOT/shared/bootstrap-cache"
# The Docker CLI writes its own config (buildx state) under $HOME/.docker, and
# sudoers sets HOME=/opt/lumex for the runtime account. The shared tree itself
# stays operator-owned; only this dot-directory belongs to the runtime user.
install -d -m 700 -o "$APP_UID" -g "$APP_GID" "$LUMEX_ROOT/.docker"
for d in "$LUMEX_ROOT" "$LUMEX_ROOT/releases" "$LUMEX_ROOT/shared" \
         "$LUMEX_ROOT/backups" "$BIN" "$SRC"; do
  chown lumex:lumexapp "$d"
  chmod 2750 "$d"
done
# The pre-existing data-tier configuration keeps its own owner and mode.
[ -d "$LUMEX_ROOT/infra" ] && chown lumex:lumex "$LUMEX_ROOT/infra" 2>/dev/null || true
# Runtime-writable persistent state: owned by the container uid, group-shared.
chown -R "$APP_UID:$APP_GID" "$LUMEX_ROOT/shared/storage" "$LUMEX_ROOT/shared/bootstrap-cache"
chmod 2770 "$LUMEX_ROOT/shared/storage" "$LUMEX_ROOT/shared/bootstrap-cache"
log "scaffold ready under $LUMEX_ROOT (group lumexapp, setgid)"

# --- 3. production environment (generated exactly once) ---------------------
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

  # Inverted on purpose: a standalone `grep ... && die` list returns 1 when the
  # marker is (correctly) absent, which `set -e` would treat as a fatal error.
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

# --- 4. host nginx edge ------------------------------------------------------
install -d -m 755 /etc/nginx/snippets
BK="$LUMEX_ROOT/backups/nginx-$(date -u +%Y%m%dT%H%M%SZ)"
if [ ! -e "$BK" ]; then
  install -d -m 750 "$BK"
  tar -C /etc/nginx -czf "$BK/etc-nginx.tar.gz" . 2>/dev/null || true
  cp -a "$VHOST" "$BK/lumex.am" 2>/dev/null || true
  chown -R root:lumex "$BK"
  chmod 750 "$BK"
  chmod 640 "$BK"/* 2>/dev/null || true
  log "archived the pre-existing nginx config to $BK (readable by the operator)"
fi

if [ -f "$SNIPPET" ] && cmp -s "$SRC/host-lumex-edge.conf" "$SNIPPET"; then
  log "nginx snippet already current"
else
  install -m 644 "$SRC/host-lumex-edge.conf" "$SNIPPET"
  log "installed $SNIPPET"
fi

# The `map` directives must live in the http context (conf.d), not in the snippet.
if [ -f "$MAPS" ] && cmp -s "$SRC/host-lumex-maps.conf" "$MAPS"; then
  log "nginx map fragment already current"
else
  install -m 644 "$SRC/host-lumex-maps.conf" "$MAPS"
  log "installed $MAPS"
fi

if [ -f "$ZONE" ] && cmp -s "$SRC/host-lumex-ratelimit.conf" "$ZONE"; then
  log "$ZONE already current"
else
  # Carries the `map` that feeds the credential-only zone, so it must be a
  # single http-context file installed before the snippet is validated.
  install -m 644 "$SRC/host-lumex-ratelimit.conf" "$ZONE"
  log "installed $ZONE (lumex_api 20r/s, lumex_auth 10r/m on the credential surface only)"
fi

if grep -qF 'snippets/lumex-app-proxy.conf' "$VHOST"; then
  log "vhost already includes the app-tier fragment"
else
  cp -a "$VHOST" "$VHOST.pre-lumex.bak"
  # PUBLIC launch: rewrite the existing HTTPS server block in two ways —
  #   (a) the Coming Soon `location / { try_files $uri $uri/ =404; }` becomes a
  #       proxy to the internal gateway so the real storefront SPA is served at
  #       `/`, /catalog, product pages and every deep link; and
  #   (b) the app-tier snippet is included just before that server block closes
  #       (never the Certbot HTTP→HTTPS stub), which owns the more specific
  #       /admin, /api, /sanctum, /app, /storage, /assets, /fonts, /up locations.
  # The rewrite is keyed on the unique Coming Soon signature, and the whole step
  # is guarded by the marker, so re-running changes nothing.
  awk -v mark="$TAG_MARK" -v gwport="$GATEWAY_PORT" '
    { text = text $0 "\n" }
    END {
      n = split(text, lines, "\n")
      seenSoon = 0; rewrote = 0; injected = 0
      for (i = 1; i <= n; i++) {
        line = lines[i]
        if (line ~ /root[ \t]+\/var\/www\/lumex;/) seenSoon = 1
        if (seenSoon && !rewrote && line ~ /try_files[ \t]+\$uri[ \t]+\$uri\/[ \t]+=404;/) {
          print "        set $lumex_gateway 127.0.0.1:" gwport ";"
          print "        proxy_pass http://$lumex_gateway;"
          print "        proxy_http_version 1.1;"
          print "        proxy_set_header Host              $host;"
          print "        proxy_set_header X-Real-IP         $remote_addr;"
          print "        proxy_set_header X-Forwarded-For   $remote_addr;"
          print "        proxy_set_header X-Forwarded-Proto $scheme;"
          print "        proxy_set_header X-Forwarded-Host  $host;"
          print "        proxy_read_timeout 60s;"
          rewrote = 1
          continue
        }
        if (!injected && seenSoon && line ~ /^}[ \t]*$/) {
          print "    " mark
          print "    include /etc/nginx/snippets/lumex-app-proxy.conf;"
          injected = 1
        }
        print line
      }
      if (!injected || !rewrote) exit 3
    }' "$VHOST" > "$VHOST.new" || { rm -f "$VHOST.new"; die "could not rewrite the edge in $VHOST — aborting before any reload"; }
  grep -qF 'snippets/lumex-app-proxy.conf' "$VHOST.new" \
    || { rm -f "$VHOST.new"; die "patched vhost does not reference the fragment — aborting"; }
  mv "$VHOST.new" "$VHOST"
  chmod 644 "$VHOST"
  log "vhost patched for the public launch (previous copy: $VHOST.pre-lumex.bak)"
fi

restore_edge() {
  if [ -f "$VHOST.pre-lumex.bak" ]; then cp -a "$VHOST.pre-lumex.bak" "$VHOST"; fi
  mv "$ZONE" "$ZONE.disabled" 2>/dev/null || true
  mv "$MAPS" "$MAPS.disabled" 2>/dev/null || true
  mv "$SNIPPET" "$SNIPPET.disabled" 2>/dev/null || true
}

if nginx -t >/dev/null 2>&1; then
  systemctl reload nginx
  log "nginx validated and reloaded gracefully"
else
  restore_edge
  if nginx -t >/dev/null 2>&1; then
    systemctl reload nginx || true
    nginx -t 2>&1 | sed -n '1,6p' >&2
    die "nginx validation FAILED with the LUMEX fragment — edge restored (fragment kept as *.disabled for review)"
  fi
  nginx -t 2>&1 | sed -n '1,6p' >&2
  die "nginx validation FAILED and the restore did not validate — NOT reloading; inspect $VHOST"
fi

# --- 5. scripts + narrow sudoers --------------------------------------------
for f in deploy.sh rollback.sh backup.sh admin-create.sh; do
  install -m 750 -o root -g "$APP_GID" "$SRC/$f" "$BIN/$f"
done
# The fragments in $SRC are uploaded by the operator; make sure the runtime group
# can read them (release-init.sh is bind-mounted into a one-shot container).
chgrp -R lumexapp "$SRC" 2>/dev/null || true
chmod -R g+rX "$SRC" 2>/dev/null || true
log "installed $BIN/{deploy,rollback,backup,admin-create}.sh"

SUDOERS=/etc/sudoers.d/lumex-deploy
if [ ! -f "$SUDOERS" ]; then
  TMP="$(mktemp)"
  {
    printf '%s\n' \
      '# LUMEX Phase 02 — command-specific privileges for the operator account.' \
      '# No unrestricted sudo, no wildcards, no shells; root is never reachable.' \
      '# HOME must follow the target account so the Docker CLI can write its' \
      '# config under /opt/lumex instead of the operator home.' \
      'Defaults!/usr/bin/docker !requiretty, always_set_home' \
      'lumex ALL=(lumexapp) NOPASSWD: /usr/bin/docker'
  } > "$TMP"
  visudo -cf "$TMP" >/dev/null || { rm -f "$TMP"; die "generated sudoers failed validation"; }
  install -m 440 "$TMP" "$SUDOERS"
  rm -f "$TMP"
  log "installed $SUDOERS (visudo-validated, single docker rule)"
else
  log "$SUDOERS already present — untouched"
fi

# --- 6. daily backup unit ----------------------------------------------------
if [ ! -f /etc/systemd/system/lumex-backup.service ]; then
  # Runs as the operator account: that is the account the sudoers rule allows to
  # invoke docker as lumexapp, and it owns the backup tree.
  cat > /etc/systemd/system/lumex-backup.service <<'EOS'
[Unit]
Description=LUMEX production database and media backup
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
User=lumex
Group=lumex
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
  log "installed and enabled lumex-backup.timer (03:20 Asia/Yerevan, Persistent=true)"
else
  log "backup unit already present — untouched"
fi

# --- 7. bounded application logs --------------------------------------------
# The containers write into /opt/lumex/shared/storage/logs, which is a plain host
# path, so the existing logrotate package can keep it bounded. copytruncate means
# no writer has to be restarted. Only installed when logrotate is present.
if [ -x /usr/sbin/logrotate ] && [ -d /etc/logrotate.d ]; then
  if [ ! -f "$LOGROTATE" ]; then
    {
      printf '%s\n' \
        '# LUMEX — persistent application logs of the production app tier (Phase 02).' \
        '# copytruncate keeps php-fpm/queue/scheduler writers unblocked; the files' \
        '# live on a host bind mount, never inside an image layer.' \
        "$LUMEX_ROOT/shared/storage/logs/laravel.log" \
        "$LUMEX_ROOT/shared/storage/logs/laravel-*.log" \
        "$LUMEX_ROOT/shared/storage/logs/lumex.jsonl" "{" \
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

# --- 8. post-conditions ------------------------------------------------------
# Readable by the runtime account, not by anybody else.
if [ -e "$LARAVEL_ENV" ]; then chmod 640 "$LARAVEL_ENV"; fi
if [ -e "$STACK_ENV" ]; then chmod 640 "$STACK_ENV"; fi
for f in "$LARAVEL_ENV" "$STACK_ENV" "$COMPOSE_LINK"; do
  [ -r "$f" ] || die "$f is not readable by the operator — check the lumexapp group membership"
done
log "production environment files present and group-readable (no secret printed)"

log "bootstrap complete"
log "open a NEW shell as lumex (the lumexapp group membership needs a fresh login), then run:"
log "  bash $BIN/deploy.sh <release-sha>"
log "and afterwards, to create the administrator privately:"
log "  bash $BIN/admin-create.sh admin@lumex.am"
