#!/usr/bin/env bash
# Builds a throwaway, production-equivalent empty schema and runs the migration driver
# against it end to end. Nothing here touches the real `lumex` database: it is only read
# for structure (mysqldump --no-data) and for the anchor rows a fresh install would have.
#
#   bash .migrate-tmp/rehearse.sh up      # create + migrate + seed anchors
#   bash .migrate-tmp/rehearse.sh apply   # run the driver (preflight then apply)
#   bash .migrate-tmp/rehearse.sh down    # drop the scratch schema
set -Eeuo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
SCRATCH=lumex_mig_rehearsal

read_env() { awk -v k="$2" 'index($0,k"=")==1{v=substr($0,length(k)+2);gsub(/^["'\'']|["'\'']$/,"",v);print v;exit}' "$1"; }
ROOTPASS="$(read_env "$ROOT/.env" MYSQL_ROOT_PASSWORD)"
DBUSER="$(read_env "$ROOT/.env" MYSQL_USER)"
export MYSQL_PWD="$ROOTPASS"
M() { mysql -u root -h 127.0.0.1 "$@"; }

case "${1:-up}" in
up)
  M -e "DROP DATABASE IF EXISTS \`$SCRATCH\`; CREATE DATABASE \`$SCRATCH\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL PRIVILEGES ON \`$SCRATCH\`.* TO '$DBUSER'@'%'; FLUSH PRIVILEGES;"
  echo "-- structure copied from the live local schema"
  mysqldump -u root -h 127.0.0.1 --no-data --routines --triggers --no-tablespaces lumex \
    | M "$SCRATCH"
  echo "-- migrations table contents (so the driver parity gate is real)"
  mysqldump -u root -h 127.0.0.1 --no-create-info --no-tablespaces --complete-insert lumex migrations \
    | M "$SCRATCH"
  echo "-- anchor rows: a fresh install (roles, one admin, warehouse, price lists)"
  for t in roles permissions role_permission warehouses price_lists; do
    if M -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='lumex' AND table_name='$t'" | grep -q '^1$'; then
      mysqldump -u root -h 127.0.0.1 --no-create-info --no-tablespaces --ignore-table=lumex.inventory_balances lumex $t 2>/dev/null \
        | M "$SCRATCH" && echo "   seeded $t" || echo "   skipped $t"
    fi
  done
  # the single local administrator, with its role grants
  mysqldump -u root -h 127.0.0.1 --no-create-info --no-tablespaces lumex users user_role \
    | M "$SCRATCH" && echo "   seeded users/user_role"
  echo "-- empty catalog check"
  for t in products categories brands media_assets inventory_balances; do
    printf "   %-20s %s\n" "$t" "$(M -N "$SCRATCH" -e "SELECT COUNT(*) FROM \`$t\`")"
  done
  ;;
apply)
  STAGE="${2:-apply}"
  cd "$ROOT"
  DB_DATABASE="$SCRATCH" DB_USERNAME="$DBUSER" APP_URL=https://lumex.am php "$HERE/driver/migrate_catalog.php" \
    --bundle="$HERE/bundle" --stage="$STAGE" --site-origin=https://lumex.am --laravel-root="$ROOT/server"
  ;;
down)
  M -e "DROP DATABASE IF EXISTS \`$SCRATCH\`;"
  M -e "REVOKE ALL PRIVILEGES ON \`$SCRATCH\`.* FROM '$DBUSER'@'%';" 2>/dev/null || true
  echo "scratch schema dropped"
  ;;
*) echo "usage: $0 {up|apply [preflight|apply]|down}"; exit 2 ;;
esac
