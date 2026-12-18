#!/usr/bin/env bash
# LUMEX production control wrapper: status | logs | ps | restart | stop | up | shell | artisan.
# Thin, safe front for `docker compose --env-file deploy/.env.prod -f compose.prod.yaml`.
# Never removes volumes. `down` is intentionally NOT exposed here (see restore/deploy).
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_prod_common.sh"

cmd="${1:-status}"; shift || true
case "$cmd" in
  up)       require_env; compose up -d "$@" ;;
  status)   require_env; compose ps ;;
  logs)     require_env; compose logs -f --tail=100 "$@" ;;
  restart)  require_env; compose restart "$@" ;;
  stop)     require_env; compose stop "$@" ;;
  scale)    require_env; svc="$1"; n="$2"; compose up -d --no-deps --scale "$svc=$n" "$svc" ;;
  shell)    require_env; compose exec app sh ;;
  artisan)  require_env; compose exec app php artisan "$@" ;;
  health)   require_env; compose exec -T app php artisan tinker --execute='echo "app ok";' ;;
  *) sed -n '2,8p' "$0"; exit 2 ;;
esac
