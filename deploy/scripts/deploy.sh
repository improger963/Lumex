#!/usr/bin/env bash
# LUMEX production deploy / update.
# ---------------------------------------------------------------------------
# Idempotent, non-destructive rollout (audit F05 — fail-closed gates):
#   0. pre-flight: env files; TLS certs REQUIRED unless --allow-missing-tls
#   1. pre-deploy backup — REQUIRED (a failed backup aborts the deploy unless
#      --skip-backup is explicit)
#   2. build images
#   3. start infra (mysql + both redis instances), wait healthy
#   4. bring the app tier up; entrypoint runs ADDITIVE migrate --force + caches
#   5. restart queue/scheduler/reverb to pick up new code
#   6. verify: readiness via /api/v1/health/ready (not just /up liveness),
#      pending-migration check, worker/scheduler/reverb running
#
# Usage:  deploy/scripts/deploy.sh [--skip-backup] [--no-build] [--allow-missing-tls]
# Never runs migrate:fresh / db:wipe / down -v. Volumes are sacred.
set -euo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_prod_common.sh"

SKIP_BACKUP=0; NO_BUILD=0; ALLOW_NO_TLS=0
for a in "$@"; do
  case "$a" in
    --skip-backup)       SKIP_BACKUP=1 ;;
    --no-build)          NO_BUILD=1 ;;
    --allow-missing-tls) ALLOW_NO_TLS=1 ;;
    -h|--help) sed -n '2,18p' "$0"; exit 0 ;;
    *) die "unknown flag: $a" ;;
  esac
done

require_env
detect_docker

# --- 0. pre-flight ------------------------------------------------------------
# Audit F05: missing TLS used to be a warning while nginx still fails to serve
# HTTPS — now it is a hard gate with one visible, deliberate bypass.
if [ ! -f "$DEPLOY_DIR/tls/fullchain.pem" ] || [ ! -f "$DEPLOY_DIR/tls/privkey.pem" ]; then
  if [ "$ALLOW_NO_TLS" != "1" ]; then
    die "no TLS cert in deploy/tls/ — refusing to deploy without HTTPS.
       Bootstrap certs first (deploy/tls/README.md), or pass --allow-missing-tls
       for an explicit, temporary HTTP-only emergency deployment."
  fi
  warn "deploying WITHOUT TLS certs (--allow-missing-tls) — emergency mode only."
fi

SITE="$(read_env_val "$ENV_FILE" LUMEX_SITE_URL)"
info "deploying LUMEX to ${SITE:-<unset>}"

# --- 1. pre-deploy backup (rollback point) ------------------------------------
# Audit F05: a failed backup means there is NO rollback point — continuing would
# deploy unrecoverably. Fail closed instead.
if [ "$SKIP_BACKUP" = "0" ]; then
  info "taking a pre-deploy backup (rollback point)"
  "$DEPLOY_DIR/scripts/backup.sh" --label pre-deploy \
    || die "pre-deploy backup FAILED — deploy aborted (no rollback point). Fix the backup or pass --skip-backup explicitly."
else
  warn "skipping pre-deploy backup (--skip-backup) — deploying without a rollback point"
fi

# --- 2. build -----------------------------------------------------------------
if [ "$NO_BUILD" = "0" ]; then
  info "building images (backend + client/edge)"
  compose build
else
  warn "skipping image build (--no-build)"
fi

# --- 3. infra -----------------------------------------------------------------
info "ensuring infrastructure is healthy (mysql, redis, redis-cache)"
compose up -d --wait mysql redis redis-cache

# --- 4. app tier --------------------------------------------------------------
info "starting app tier (app runs additive migrate --force on boot)"
compose up -d app
compose up -d --wait nginx reverb queue scheduler

# --- 5. verify ----------------------------------------------------------------
# Audit F05: /up is a liveness probe for the edge only. Readiness means the API
# answers through the edge — probe /api/v1/health/ready (checks app + DB).
info "waiting for the edge, then probing API readiness"
i=0
until compose exec -T nginx wget -qO- "http://127.0.0.1/api/v1/health/ready" >/dev/null 2>&1; do
  i=$((i + 1)); [ "$i" -ge 20 ] && { err "API not ready via /api/v1/health/ready after 60s"; compose ps; exit 1; }
  sleep 3
done
ok "API readiness: /api/v1/health/ready answers through the edge"

# Audit F05: `migrate:status` succeeding only proves the command ran — check for
# PENDING migrations explicitly. BUG-016: `--json` is not an option of that
# command, so the previous gate could never read anything and the schema-drift
# check silently did nothing. Match the real tabular output ("…… Pending").
if MIG="$(compose exec -T app php artisan migrate:status 2>/dev/null)"; then
  if printf '%s' "$MIG" | grep -Eiq 'pending'; then
    die "PENDING migrations detected after deploy — app booted with an out-of-date schema. Check app logs and migration state."
  fi
  ok "migrations in sync (no pending)"
else
  warn "could not read migration status (check app logs)"
fi

# Audit F05: background processing must actually be running, not just "started".
FAILED=0
for svc in queue scheduler reverb; do
  STATE="$(compose ps --format '{{.Name}} {{.State}}' 2>/dev/null | awk -v s="$svc" '$1 ~ s {print $2; exit}')"
  if [ "$STATE" != "running" ] && [ "$STATE" != "up" ]; then
    err "$svc is not running (state: ${STATE:-unknown})"; FAILED=1
  fi
done
[ "$FAILED" = "0" ] && ok "queue, scheduler and reverb are running" \
  || die "background services not healthy — inspect: compose logs queue scheduler reverb"

compose ps
ok "deploy complete: ${SITE:-app} is up."
info "logs:   deploy/scripts/prod.sh logs   |   status: make prod-status"