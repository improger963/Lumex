#!/usr/bin/env bash
# LUMEX — Phase 02 administrator creation (private, interactive).
# ---------------------------------------------------------------------------
# Usage:
#   sudo bash /opt/lumex/bin/admin-create.sh [email]   # default: admin@lumex.am
#
# Runs as root over an interactive `ssh -t` session (there is no standing Docker
# grant), and needs a real TTY because `lumex:admin:create` prompts for the
# password twice.
#
# Why a wrapper exists instead of a bare `compose exec app php artisan ...`:
#   the release initializer warms `bootstrap/cache/config.php`, and Laravel reads
#   environment values when that cache is BUILT, not at request time. The
#   `lumex:admin:create` command refuses to run in production unless
#   LUMEX_BOOTSTRAP_ADMIN=true, and the project keeps that flag false everywhere,
#   so a plain `-e LUMEX_BOOTSTRAP_ADMIN=true exec` would be ignored by the cached
#   config. This script therefore:
#     1. drops the config cache for the duration of the one-shot container,
#     2. runs the interactive command with the flag set for that process only,
#     3. re-warms every cache from the NORMAL environment (flag back to false),
#     4. proves the cached config no longer enables bootstrap admin.
#
# Password handling: `lumex:admin:create` uses Symfony's hidden prompt twice. The
# value is never an argument, never in the host process list, never in a log and
# never echoed here. `docker compose run` attaches a TTY, so the prompt is secure.
# The command is idempotent and safe: an existing email is promoted to the admin
# role; it does not create a second account and this script never passes --password.
set -euo pipefail

LUMEX_ROOT=/opt/lumex
SHARED="$LUMEX_ROOT/shared"
CURRENT="$LUMEX_ROOT/current"
COMPOSE_FILE="$SHARED/compose.app.yaml"
STACK_ENV="$SHARED/stack.env"
PROJECT=lumex-app
GATEWAY_PORT="${LUMEX_GATEWAY_PORT:-8082}"
if [ -r "$STACK_ENV" ]; then
  _gp="$(sed -n 's/^LUMEX_GATEWAY_PORT=//p' "$STACK_ENV" | head -1)"
  if [ -n "$_gp" ]; then GATEWAY_PORT="$_gp"; fi
  unset _gp
fi
EMAIL="${1:-admin@lumex.am}"

log() { printf '[lumex-admin] %s\n' "$*"; }
die() { printf '[lumex-admin] FATAL: %s\n' "$*" >&2; exit 1; }
[ "$(id -u)" = "0" ] || die "run as root: sudo bash $0 [email] (there is no standing Docker grant)"

case "$EMAIL" in
  ''|*[!A-Za-z0-9._@+-]*) die "refusing: '${EMAIL}' is not a plain email address";;
esac
[ -e "$COMPOSE_FILE" ] || die "missing $COMPOSE_FILE — run bootstrap.sh"
[ -L "$CURRENT" ] || die "no current release — run deploy.sh first"

compose() {
  docker compose \
    --env-file "$STACK_ENV" -f "$COMPOSE_FILE" -p "$PROJECT" \
    --project-directory "$CURRENT" "$@"
}

# The application must be up: the one-shot container shares its runtime caches.
if ! curl -fsS --max-time 5 "http://127.0.0.1:$GATEWAY_PORT/gateway-health" >/dev/null 2>&1; then
  die "the web gateway is not answering on 127.0.0.1:$GATEWAY_PORT — start the stack before creating an administrator"
fi

# --- never reset an existing account (FAIL CLOSED) --------------------------
# `lumex:admin:create` re-sets the password when the email already exists (its
# documented promotion path). That would silently invalidate a live account, so the
# wrapper refuses whenever the account is present. It also FAILS CLOSED: an
# administrator is created ONLY when absence is positively confirmed. If the probe
# errors, times out or returns anything other than the exact token `absent`, the
# script aborts rather than risk resetting a credential it could not disprove.
# Promotion stays available deliberately, by hand:
#   sudo docker compose ... run --rm -e LUMEX_BOOTSTRAP_ADMIN=true app \
#     php artisan lumex:admin:create --email=<existing>
EXISTING="$(compose run --rm --no-deps -e LUMEX_ADMIN_EMAIL="$EMAIL" --entrypoint /bin/bash app -c '
  cd /var/www/html
  php artisan tinker --execute="
    \$u = \Illuminate\Support\Facades\DB::table(\"users\")->where(\"email\", strtolower((string) getenv(\"LUMEX_ADMIN_EMAIL\")))->first();
    echo \$u ? \"exists\" : \"absent\";
  "
' 2>/dev/null | tail -n 1 | tr -d "[:space:]" || true)"
if [ "$EXISTING" = "exists" ]; then
  die "an account with $EMAIL already exists — this wrapper never resets a password. Run the artisan command directly if a credential rotation is really intended."
fi
if [ "$EXISTING" != "absent" ]; then
  die "could not positively confirm that $EMAIL is absent (probe returned: '${EXISTING}'). Refusing to create — verify DB connectivity and the running stack, then retry."
fi
log "absence positively confirmed for $EMAIL — a new administrator will be created"

log "creating the administrator interactively: $EMAIL"
log "you will be asked for the password twice; it is never shown, stored or logged"
compose run --rm --no-deps -e LUMEX_BOOTSTRAP_ADMIN=true \
  --entrypoint /bin/bash app -c '
    set -euo pipefail
    cd /var/www/html
    php artisan config:clear >/dev/null 2>&1 || true
    php artisan lumex:admin:create --email="$1"
  ' _ "$EMAIL" || die "administrator creation failed — no cache state was re-warmed with the temporary flag"

# Re-warm from the normal environment: env_file carries LUMEX_BOOTSTRAP_ADMIN=false.
log "re-freezing the production caches with the normal environment"
compose run --rm --no-deps --entrypoint /bin/bash app -c '
  set -euo pipefail
  cd /var/www/html
  php artisan config:cache >/dev/null
  php artisan route:cache  >/dev/null
  php artisan event:cache  >/dev/null
  php artisan view:cache   >/dev/null 2>&1 || true
' || die "cache re-warm failed — run: compose run --rm app -c 'php artisan config:cache'"

# Proof that the bootstrap gate is closed again in the frozen configuration.
GATE="$(compose run --rm --no-deps --entrypoint /bin/sh app -c \
  "grep -o \"bootstrap_admin_enabled' => [a-z]*\" /var/www/html/bootstrap/cache/config.php | tail -1" 2>/dev/null || true)"
if printf '%s' "$GATE" | grep -q 'false'; then
  log "verified: LUMEX_BOOTSTRAP_ADMIN is false again in the cached production config"
else
  log "WARNING: could not confirm the cached bootstrap-admin flag ('$GATE') — check bootstrap/cache/config.php"
fi

# Confirm the account exists with the admin role, without printing anything secret.
compose run --rm --no-deps -e LUMEX_ADMIN_EMAIL="$EMAIL" --entrypoint /bin/bash app -c '
  cd /var/www/html
  php artisan tinker --execute="
    \$db = \Illuminate\Support\Facades\DB::class;
    \$u = \$db::table(\"users\")->where(\"email\", strtolower((string) getenv(\"LUMEX_ADMIN_EMAIL\")))->first();
    \$id = \$u->id ?? 0;
    \$grants = \$id ? \$db::table(\"user_role\")->where(\"user_id\", \$id)->count() : 0;
    printf(\"user=%d role_grants=%d status=%s\n\", \$id, \$grants, \$u->status ?? \"none\");
  "
' 2>/dev/null | tail -1 || log "verification query skipped"

log "done — sign in at https://lumex.am/admin/login"
