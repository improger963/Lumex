#!/usr/bin/env bash
# LUMEX — one-command PRODUCTION deployment from the local workstation.
# ---------------------------------------------------------------------------
# Runs on the SHOP COMPUTER after you have pushed to GitHub. It never touches the
# database destructively, never overwrites production products/orders/customers/
# prices/stock/CMS/settings/passwords/APP_KEY/uploads, and rolls the application
# back automatically if the new release fails its health gate. The public switch
# (Coming Soon -> storefront) happens INSIDE deploy.sh, gated on the loopback
# gateway health + Laravel readiness, so a broken release never goes live.
#
# Usage:
#   bash scripts/deploy-production.sh bootstrap      # one-time VPS infra setup
#   bash scripts/deploy-production.sh                # sync + deploy latest origin/main
#   bash scripts/deploy-production.sh <sha>          # sync + deploy an explicit revision
#   bash scripts/deploy-production.sh status         # production service status
#   bash scripts/deploy-production.sh logs [svc]     # tail production logs
#   bash scripts/deploy-production.sh backup         # manual DB + media backup
#   bash scripts/deploy-production.sh rollback       # switch to previous release
#
# PRIVILEGE MODEL: there is deliberately NO standing sudoers / passwordless Docker
# grant on the VPS. Every privileged action runs as root through an interactive
# `ssh -t` session, so sudo prompts for the password once, in your terminal. The
# read-only readiness probe below does not need sudo and is run without a TTY.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SSH_KEY="${LUMEX_SSH_KEY:-$HOME/.ssh/lumex_production}"
SSH_USER="${LUMEX_SSH_USER:-lumex}"
SSH_HOST="${LUMEX_SSH_HOST:-79.132.138.210}"
SSH_PORT="${LUMEX_SSH_PORT:-22}"
REMOTE_ROOT="${LUMEX_REMOTE_ROOT:-/opt/lumex}"
GATEWAY_PORT="${LUMEX_GATEWAY_PORT:-8082}"
REPO_URL="${LUMEX_REPO_URL:-https://github.com/improger963/Lumex.git}"
BRANCH="${LUMEX_BRANCH:-main}"

BASE=(-o IdentitiesOnly=yes -i "$SSH_KEY" -p "$SSH_PORT" "$SSH_USER@$SSH_HOST")
RNO() { ssh -o BatchMode=yes "${BASE[@]}" "$@"; }          # key-only, no sudo (probe / sync)
RTY() { ssh -t "${BASE[@]}" "$@"; }                          # allocate a TTY so sudo can prompt

log() { printf '[lumex-prod] %s\n' "$*"; }
die() { printf '[lumex-prod] FATAL: %s\n' "$*" >&2; exit 1; }

command -v git >/dev/null || die "git is required"
[ -r "$SSH_KEY" ] || die "production SSH key not found at $SSH_KEY (set LUMEX_SSH_KEY)"
RNO true >/dev/null 2>&1 || die "cannot reach $SSH_USER@$SSH_HOST with the production key"

sync_fragments() {
  RNO "mkdir -p $REMOTE_ROOT/app"
  scp -q -o IdentitiesOnly=yes -i "$SSH_KEY" -P "$SSH_PORT" \
    "$REPO_ROOT"/deploy/prod-vps/*.sh \
    "$REPO_ROOT"/deploy/prod-vps/*.conf \
    "$REPO_ROOT"/deploy/prod-vps/*.yaml \
    "$REPO_ROOT"/deploy/prod-vps/*.template \
    "$REPO_ROOT"/deploy/prod-vps/Dockerfile.app \
    "$REPO_ROOT"/deploy/prod-vps/Dockerfile.web \
    "$SSH_USER@$SSH_HOST:$REMOTE_ROOT/app/"
  log "deployment fragments synced to $REMOTE_ROOT/app"
}

COMPOSE_PS="sudo docker compose --env-file $REMOTE_ROOT/shared/stack.env -f $REMOTE_ROOT/shared/compose.app.yaml -p lumex-app --project-directory $REMOTE_ROOT/current ps"

# --- subcommands -------------------------------------------------------------
ACTION="${1:-deploy}"; shift || true
case "$ACTION" in
  status)
    RTY "$COMPOSE_PS"
    log "loopback readiness:"
    RNO "curl -fsS --max-time 10 http://127.0.0.1:$GATEWAY_PORT/api/v1/health/ready" \
      || log "readiness probe unavailable"
    exit 0;;
  logs)
    svc="${1:-app}"; n="${2:-120}"
    RTY "sudo docker logs --tail=$n -f lumex-app-${svc}-1"
    exit 0;;
  backup)
    RTY "sudo bash $REMOTE_ROOT/bin/backup.sh --label manual"
    exit 0;;
  rollback)
    RTY "sudo bash $REMOTE_ROOT/bin/rollback.sh ${1:-}"
    exit 0;;
  bootstrap)
    cd "$REPO_ROOT"; sync_fragments
    RTY "sudo bash $REMOTE_ROOT/app/bootstrap.sh"
    log "infrastructure ready. Coming Soon is still live; run a deploy to cut over."
    exit 0;;
  deploy)
    TARGET_REV="${1:-}"
    ;;
  *)
    # a bare sha as the first argument is treated as an explicit deploy target
    TARGET_REV="$ACTION"
    ;;
esac

# --- 1. resolve the exact revision ------------------------------------------
cd "$REPO_ROOT"
git fetch --quiet origin "$BRANCH" || die "git fetch origin $BRANCH failed"
SHA="$(git rev-parse "origin/$BRANCH")"
if [ -n "${TARGET_REV:-}" ]; then
  SHA="$(git rev-parse --verify "${TARGET_REV}^{commit}" 2>/dev/null)" || die "revision $TARGET_REV not found locally; fetch it first"
fi
log "target revision: $SHA"

# --- 2. sync the deployment fragments so config changes propagate -----------
sync_fragments

# --- 3. run the release on the VPS (build -> migrate -> switch -> cutover) ---
log "starting deploy on the VPS (you will be prompted for sudo once)"
RTY "sudo bash $REMOTE_ROOT/bin/deploy.sh '$SHA'"
log "deployed $SHA"
log "verify: https://lumex.am  /catalog  /admin/login  /api/v1/health/ready"
