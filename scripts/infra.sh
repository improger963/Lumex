#!/usr/bin/env bash
# LUMEX Docker infrastructure controller: up | down | status | ps.
# NEVER removes persistent volumes (no `down -v`, no `rm`). Respects the local
# sudo-based Docker setup via detect_docker().
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_common.sh"

cmd_up() {
  ensure_dirs
  detect_docker
  if [ ! -f "$ROOT_DIR/.env" ]; then
    warn "root .env not found — compose may start with empty credentials."
    warn "  run 'make setup' or copy .env.example to .env first."
  fi
  info "starting infrastructure (docker compose up -d)"
  compose up -d
  info "waiting for health..."
  sleep 2
  compose ps
  ok "infra up (MySQL :3306, Redis :6379, Mailpit :1025/:8025)"
}

cmd_down() {
  detect_docker
  warn "stopping infrastructure (this preserves docker volumes by design)"
  compose down
  ok "infra down (named volumes retained)"
}

cmd_status() {
  detect_docker
  compose ps
}

usage() {
  cat <<'USAGE'
Usage: infra.sh <command>
Commands:
  up       Start MySQL, Redis, Mailpit (docker compose up -d)
  down     Stop containers. Volumes are preserved (never -v / never prune).
  status   Show container status
USAGE
}

case "${1:-}" in
  up)     cmd_up ;;
  down)   cmd_down ;;
  status|ps) cmd_status ;;
  ""|-h|--help|help) usage ;;
  *) usage; exit 2 ;;
esac
