#!/usr/bin/env bash
# LUMEX database migration helper.
# NON-DESTRUCTIVE: runs `php artisan migrate` only. It never calls
# migrate:fresh / db:wipe / reset. Extra args are forwarded (e.g. `--seed`).
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_common.sh"

[ -f "$SERVER_DIR/artisan" ] || die "server/artisan not found — run 'make setup' first"
[ -f "$SERVER_DIR/.env" ]    || die "server/.env missing — run 'make setup' first"

# Warn (do not block) if the configured database is unreachable.
if port_listening 3306; then :; else warn "MySQL :3306 is not listening — 'make infra-up' may be needed"; fi
if port_listening 6379; then :; else warn "Redis :6379 is not listening — 'make infra-up' may be needed"; fi

info "running php artisan migrate ${*:---no-interaction}"
cd "$SERVER_DIR" && exec php artisan migrate "$@"
