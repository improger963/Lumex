#!/usr/bin/env bash
# LUMEX — one-command PRODUCTION deployment from the local workstation.
# ---------------------------------------------------------------------------
# Runs on the SHOP COMPUTER after you have pushed to GitHub. It never touches the
# database destructively, never overwrites production products/orders/customers/
# prices/stock/CMS/settings/passwords/APP_KEY/uploads, and rolls the application
# back automatically if the new release fails its health gate.
#
# Usage:
#   bash scripts/deploy-production.sh              # deploy latest origin/main
#   bash scripts/deploy-production.sh <sha>        # deploy an explicit revision
#   bash scripts/deploy-production.sh status       # production service status
#   bash scripts/deploy-production.sh logs [svc]   # tail production logs
#   bash scripts/deploy-production.sh backup       # manual DB + media backup
#   bash scripts/deploy-production.sh rollback     # switch to previous release
#
# The privileged one-time setup (sudo bash /opt/lumex/app/bootstrap.sh) must have
# been run once on the VPS; after that everything here is passwordless through the
# narrow /etc/sudoers.d/lumex-deploy rule (lumex -> lumexapp -> /usr/bin/docker).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SSH_KEY="${LUMEX_SSH_KEY:-$HOME/.ssh/lumex_production}"
SSH_USER="${LUMEX_SSH_USER:-lumex}"
SSH_HOST="${LUMEX_SSH_HOST:-79.132.138.210}"
SSH_PORT="${LUMEX_SSH_PORT:-22}"
REMOTE_ROOT="${LUMEX_REMOTE_ROOT:-/opt/lumex}"
REPO_URL="${LUMEX_REPO_URL:-https://github.com/improger963/Lumex.git}"
BRANCH="${LUMEX_BRANCH:-main}"

SSH=(ssh -o IdentitiesOnly=yes -o BatchMode=yes -i "$SSH_KEY" -p "$SSH_PORT" "$SSH_USER@$SSH_HOST")
RSH() { "${SSH[@]}" "$@"; }

log() { printf '[lumex-prod] %s\n' "$*"; }
die() { printf '[lumex-prod] FATAL: %s\n' "$*" >&2; exit 1; }

command -v git >/dev/null || die "git is required"
[ -r "$SSH_KEY" ] || die "production SSH key not found at $SSH_KEY (set LUMEX_SSH_KEY)"
RSH true >/dev/null 2>&1 || die "cannot reach $SSH_USER@$SSH_HOST with the production key"

# --- subcommands that do not deploy -----------------------------------------
ACTION="${1:-deploy}"; shift || true
TARGET_REV=""
case "$ACTION" in
  status)
    RSH "sudo -n -u lumexapp docker compose --env-file $REMOTE_ROOT/shared/stack.env -f $REMOTE_ROOT/shared/compose.app.yaml -p lumex-app --project-directory $REMOTE_ROOT/current ps"
    log "public edge:"
    RSH "curl -fsS --max-time 10 http://127.0.0.1:8082/api/v1/health/ready" || log "readiness probe unavailable"
    exit 0;;
  logs)
    svc="${1:-app}"; n="${2:-120}"
    RSH "sudo -n -u lumexapp docker logs --tail=$n -f lumex-app-${svc}-1"
    exit 0;;
  backup)
    RSH "bash $REMOTE_ROOT/bin/backup.sh --label manual"
    exit 0;;
  rollback)
    RSH "bash $REMOTE_ROOT/bin/rollback.sh ${1:-}"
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
if [ -n "$TARGET_REV" ]; then
  SHA="$(git rev-parse --verify "${TARGET_REV}^{commit}" 2>/dev/null)" || die "revision $TARGET_REV not found locally; fetch it first"
fi
log "target revision: $SHA"

# --- 2. sync the deployment fragments so config changes propagate -----------
# deploy.sh overlays /opt/lumex/app into the release build context; uploading the
# tracked fragments from the repository keeps production config reproducible and
# records the exact revision in the release.
RSH "mkdir -p $REMOTE_ROOT/app"
scp -q -o IdentitiesOnly=yes -i "$SSH_KEY" -P "$SSH_PORT" \
  "$REPO_ROOT"/deploy/prod-vps/*.sh \
  "$REPO_ROOT"/deploy/prod-vps/*.conf \
  "$REPO_ROOT"/deploy/prod-vps/*.yaml \
  "$REPO_ROOT"/deploy/prod-vps/*.template \
  "$REPO_ROOT"/deploy/prod-vps/Dockerfile.app \
  "$REPO_ROOT"/deploy/prod-vps/Dockerfile.web \
  "$SSH_USER@$SSH_HOST:$REMOTE_ROOT/app/"
log "deployment fragments synced to $REMOTE_ROOT/app"

# --- 3. run the release on the VPS (idempotent, atomic, auto-rollback) ------
log "starting deploy on the VPS"
RSH "bash $REMOTE_ROOT/bin/deploy.sh '$SHA'"
log "deployed $SHA"
log "verify: https://lumex.am  /catalog  /admin/login  /api/v1/health/ready"
