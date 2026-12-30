#!/usr/bin/env bash
# run.sh dry-run harness: exercises the orchestrator control flow against mocks.
#   bash mock/dryrun.sh            # happy path (app user can dump)
#   bash mock/dryrun.sh deny-app   # app user denied -> must fall back to root
#   bash mock/dryrun.sh deny-both  # both denied -> must abort before touching data
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MOCK_ROOT="$HERE/root"
rm -rf "$MOCK_ROOT"
mkdir -p "$MOCK_ROOT/bin" "$MOCK_ROOT/container/var/www/html/storage/app/public" \
         "$MOCK_ROOT/inbox" "$MOCK_ROOT/backups" "$MOCK_ROOT/storage/app/public/media/categories"
cp "$HERE/bin/"* "$MOCK_ROOT/bin/"
chmod +x "$MOCK_ROOT/bin/"*
: > "$MOCK_ROOT/container/var/www/html/artisan"
printf 'pre-migration media fixture\n' > "$MOCK_ROOT/storage/app/public/media/categories/old.png"

# a copy of the bundle so the harness never mutates the staged one
cp -r "$HERE/../bundle/." "$MOCK_ROOT/inbox/bundle" 2>/dev/null || mkdir -p "$MOCK_ROOT/inbox/bundle"
cp -r "$HERE/../bundle" "$MOCK_ROOT/inbox/" 2>/dev/null || true
cp "$HERE/../migrate_catalog.php" "$HERE/../driver/migrate_catalog.php" "$MOCK_ROOT/inbox/" 2>/dev/null || true
cp "$HERE/../run.sh" "$MOCK_ROOT/inbox/run.sh"

MODE="${1:-preflight}"
SCENARIO="${2:-ok}"
case "$SCENARIO" in
  ok)        MOCK_DUMP_DENY="";   MOCK_DB_DENY="" ;;
  deny-app)  MOCK_DUMP_DENY=app;  MOCK_DB_DENY="" ;;      # app user cannot dump, can query
  deny-all)  MOCK_DUMP_DENY=both; MOCK_DB_DENY=both ;;    # nothing usable -> must abort pre-write
  stub)      MOCK_DRIVER=stub ;;                          # pretend validation passed
  stub-fail) MOCK_DRIVER=stub; MOCK_DRIVER_RC=1 ;;        # pretend apply failed
esac
export MOCK_DUMP_DENY MOCK_DB_DENY MOCK_DRIVER MOCK_DRIVER_RC

export MOCK_ROOT
export PATH="$MOCK_ROOT/bin:$PATH"
export MOCK_LARAVEL_ROOT=/home/lumex/Develop/Lumex/server
export MOCK_RUN_DRIVER=1
export LUMEX_MIG_INBOX="$MOCK_ROOT/inbox"
export LUMEX_MIG_BACKUP_BASE="$MOCK_ROOT/backups"
export LUMEX_MIG_STORAGE="$MOCK_ROOT/storage"
export LUMEX_MIG_STACK_ENV="$MOCK_ROOT/stack.env"
export LUMEX_MIG_LARAVEL_ENV="$MOCK_ROOT/laravel.env"
export LUMEX_MIG_UID="$(id -u)"
export LUMEX_MIG_ORIGIN='https://lumex.am'

cat > "$MOCK_ROOT/stack.env" <<'ENV'
REDIS_PASSWORD=mock-redis-password
LUMEX_GATEWAY_PORT=8082
REDIS_CACHE_MAXMEMORY=96mb
LUMEX_SITE_URL=https://lumex.am
VITE_API_BASE_URL=
LUMEX_REVERB_APP_KEY=mock
ENV
cat > "$MOCK_ROOT/laravel.env" <<'ENV'
APP_NAME=LUMEX
APP_ENV=production
APP_URL=https://lumex.am
DB_CONNECTION=mysql
DB_DATABASE=lumex
ENV
# NOTE: deliberately no MYSQL_* keys in stack.env — reproducing the reported blocker.

bash "$MOCK_ROOT/inbox/run.sh" "$MODE"
rc=$?
echo
echo "=== harness: run.sh exit code = $rc (scenario=$SCENARIO) ==="
echo "=== harness: backups produced ==="
find "$MOCK_ROOT/backups" -type f -printf '%s\t%p\n' 2>/dev/null | sort
exit $rc
