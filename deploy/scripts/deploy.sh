#!/usr/bin/env bash
# LUMEX production deploy / update.
# ---------------------------------------------------------------------------
# Idempotent, non-destructive rollout:
#   0. pre-flight (env files, TLS, .env.prod/server.prod.env)
#   1. pre-deploy backup (so a bad migration is recoverable)
#   2. build images
#   3. start infra, wait healthy
#   4. bring the app tier up; entrypoint runs ADDITIVE migrate --force + caches
#   5. restart queue/scheduler/reverb to pick up new code
#   6. verify readiness
#
# Usage:  deploy/scripts/deploy.sh [--skip-backup] [--no-build]
# Never runs migrate:fresh / db:wipe / down -v. Volumes are sacred.
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_prod_common.sh"

SKIP_BACKUP=0; NO_BUILD=0
for a in "$@"; do
  case "$a" in
    --skip-backup) SKIP_BACKUP=1 ;;
    --no-build)    NO_BUILD=1 ;;
    -h|--help) sed -n '2,14p' "$0"; exit 0 ;;
    *) die "unknown flag: $a" ;;
  esac
done

require_env
detect_docker

# --- 0. pre-flight ------------------------------------------------------------
if [ ! -f "$DEPLOY_DIR/tls/fullchain.pem" ] || [ ! -f "$DEPLOY_DIR/tls/privkey.pem" ]; then
  warn "no TLS cert in deploy/tls/ — nginx will fail to start HTTPS."
  warn "  see deploy/tls/README.md before exposing this to traffic."
fi

SITE="$(read_env_val "$ENV_FILE" LUMEX_SITE_URL)"
info "deploying LUMEX to ${SITE:-<unset>}"

# --- 1. pre-deploy backup -----------------------------------------------------
if [ "$SKIP_BACKUP" = "0" ]; then
  info "taking a pre-deploy backup (rollback point)"
  "$DEPLOY_DIR/scripts/backup.sh" --label pre-deploy || warn "backup failed — continuing (use --skip-backup to suppress)"
else
  warn "skipping pre-deploy backup (--skip-backup)"
fi

# --- 2. build -----------------------------------------------------------------
if [ "$NO_BUILD" = "0" ]; then
  info "building images (backend + client/edge)"
  compose build
else
  warn "skipping image build (--no-build)"
fi

# --- 3. infra -----------------------------------------------------------------
info "ensuring infrastructure is healthy (mysql, redis)"
compose up -d --wait mysql redis

# --- 4. app tier --------------------------------------------------------------
info "starting app tier (app runs additive migrate --force on boot)"
compose up -d app
compose up -d --wait nginx reverb queue scheduler

# --- 5. verify ----------------------------------------------------------------
info "waiting for the edge, then probing readiness"
i=0
until compose exec -T nginx wget -qO- "http://127.0.0.1/up" >/dev/null 2>&1; do
  i=$((i + 1)); [ "$i" -ge 20 ] && { err "edge not answering /up"; compose ps; exit 1; }
  sleep 3
done

if compose exec -T app php artisan migrate:status >/dev/null 2>&1; then
  ok "migrations in sync"
else
  warn "could not read migration status (check app logs)"
fi

compose ps
ok "deploy complete: ${SITE:-app} is up."
info "logs:   deploy/scripts/prod.sh logs   |   status: make prod-status"
