#!/usr/bin/env bash
# LUMEX one-time / repeatable bootstrap. IDEMPOTENT and NON-DESTRUCTIVE:
#   * Never overwrites an existing .env or APP_KEY.
#   * Installs dependencies only when they are missing.
# Re-run any time; safe.
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_common.sh"

ensure_env() {
  local target="$1" template="$2" label="$3"
  if [ -f "$target" ]; then
    ok "$label exists — left untouched"
  elif [ -f "$template" ]; then
    cp -n "$template" "$target"
    info "$label created from $(basename "$template") — review its values"
  else
    warn "$label missing and no template found ($template)"
  fi
}

install_deps() {
  [ "${LUMEX_SKIP_INSTALL:-0}" = "1" ] && { info "skipping dependency install (LUMEX_SKIP_INSTALL=1)"; return 0; }

  if [ -d "$CLIENT_DIR/node_modules" ]; then
    ok "client node_modules present — skipping"
  else
    info "installing client dependencies (npm install)"
    ( cd "$CLIENT_DIR" && npm install ) || warn "client npm install failed"
  fi

  if [ -d "$SERVER_DIR/vendor" ]; then
    ok "server vendor present — skipping"
  else
    if command -v composer >/dev/null 2>&1; then
      info "installing server dependencies (composer install)"
      ( cd "$SERVER_DIR" && composer install --prefer-dist --no-progress ) || warn "composer install failed"
    else
      warn "composer not found — install server deps manually"
    fi
  fi

  if [ -d "$SERVER_DIR" ] && [ ! -d "$SERVER_DIR/node_modules" ] && command -v npm >/dev/null 2>&1; then
    info "installing server node_modules (for Vite/Reverb assets)"
    ( cd "$SERVER_DIR" && npm install ) || warn "server npm install failed (optional)"
  fi
}

ensure_app_key() {
  local envf="$SERVER_DIR/.env"
  [ -f "$envf" ] || return 0
  if grep -qE '^APP_KEY=base64:.+' "$envf"; then
    ok "server APP_KEY present — left untouched"
  elif command -v php >/dev/null 2>&1 && [ -f "$SERVER_DIR/artisan" ]; then
    info "generating server APP_KEY (empty value detected)"
    ( cd "$SERVER_DIR" && php artisan key:generate --ansi ) || warn "key:generate failed"
  else
    warn "server APP_KEY empty and artisan unavailable — set it manually"
  fi
}

main() {
  ensure_dirs
  info "LUMEX setup (idempotent, non-destructive)"

  # Environment files (create-if-missing only).
  ensure_env "$ROOT_DIR/.env"       "$ROOT_DIR/.env.example"       "root .env (Docker creds)"
  ensure_env "$CLIENT_DIR/.env"     "$CLIENT_DIR/.env.example"     "client .env"
  ensure_env "$SERVER_DIR/.env"     "$SERVER_DIR/.env.example"     "server .env"

  install_deps
  ensure_app_key

  echo
  ok "setup complete"
  info "next steps:"
  printf '    1. Review .env values (root DB/Redis creds, server/ DB + Reverb keys)\n'
  printf '    2. make infra-up     # MySQL, Redis, Mailpit\n'
  printf '    3. make migrate      # prepare the database\n'
  printf '    4. make dev          # React :3000, Laravel :8000, Reverb :8080, queue\n'
}

main "$@"
