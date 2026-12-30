#!/usr/bin/env bash
# LUMEX — Phase 02 release initialization (runs INSIDE one app container, once).
# ---------------------------------------------------------------------------
# The single owner of schema and reference-data changes per release. It exists so
# that no long-running service (app/reverb/queue/scheduler) can race another one on
# migrations or cache warming: the repository entrypoint is always invoked with
# LUMEX_SKIP_MIGRATE=1 / LUMEX_SKIP_CACHES=1 in this topology, and this script does
# the work exactly once, before the release is switched over.
#
# Data-safety contract:
#   * additive `migrate --force` only. No migrate:fresh, no refresh, no wipe, no
#     rollback, no hand-written DDL, no development data import.
#   * the live database is reconfirmed before anything is written; the run aborts if
#     it is not the configured schema or if a root account is in use.
#   * essential reference seeders are invoked INDIVIDUALLY. DatabaseSeeder and
#     CatalogStructureSeeder are never run — they create demo catalog content.
#   * if business rows already exist they are preserved and the run reports it;
#     nothing is ever deleted.
set -euo pipefail

log() { printf '[lumex-release-init] %s\n' "$*"; }
die() { printf '[lumex-release-init] FATAL: %s\n' "$*" >&2; exit 1; }

cd /var/www/html

[ -n "${DB_DATABASE:-}" ] || die "DB_DATABASE is not set — refusing to run"

# --- 1. reconfirm the live database identity --------------------------------
# The probe is explicitly checked rather than trusted to `set -e`: a silent abort
# here would look identical to "no such database" in the deploy log.
if ! DB_ID="$(php artisan tinker --execute='
  use Illuminate\Support\Facades\DB;
  $r = DB::selectOne("select database() as db, current_user() as usr");
  echo ($r->db ?? "?") . "|" . ($r->usr ?? "?");
' 2>/dev/null | tr -d "[:space:]")"; then
  die "cannot reach the database through artisan — refusing to migrate"
fi
[ -n "$DB_ID" ] || die "cannot reach the database — refusing to migrate"
log "connected schema: ${DB_ID%%|*} (account: ${DB_ID##*|})"
[ "${DB_ID%%|*}" = "$DB_DATABASE" ] || die "live schema '${DB_ID%%|*}' != DB_DATABASE '$DB_DATABASE' — aborting"
case "${DB_ID##*|}" in root@*) die "the root MySQL account is in use — aborting";; esac

# --- 2. business-data guard (preserve, never delete) ------------------------
if ! COUNTS="$(php artisan tinker --execute='
  use Illuminate\Support\Facades\DB;
  use Illuminate\Support\Facades\Schema;
  $tables = ["products","product_variants","categories","brands","attribute_definitions",
             "orders","payments","promotions","coupons","users","chat_conversations"];
  $out = [];
  foreach ($tables as $t) {
      if (!Schema::hasTable($t)) { continue; }
      $n = DB::table($t)->count();
      if ($n > 0) { $out[] = $t . "=" . $n; }
  }
  echo $out === [] ? "EMPTY" : implode(" ", $out);
' 2>/dev/null | tr -d "[:space:]")"; then
  die "the business-data probe failed — refusing to migrate without knowing the current state"
fi
if [ -n "$COUNTS" ] && [ "$COUNTS" != "EMPTY" ]; then
  log "existing business rows found: $COUNTS"
  log "they are PRESERVED; the affected reference steps are reported, nothing is deleted"
else
  log "business tables are empty — correct for a production launch"
fi

# --- 3. additive migrations, exactly once ----------------------------------
log "running additive migrations"
php artisan migrate --force --no-interaction 2>&1 | tail -20
MIGRATE_STATUS="$(php artisan migrate:status 2>&1 || true)"
if printf '%s\n' "$MIGRATE_STATUS" | grep -qiE 'pending'; then
  printf '%s\n' "$MIGRATE_STATUS" | grep -iE 'pending' | head -5 >&2
  die "migrations are still pending after migrate --force"
fi
log "migrations up to date (no pending entries)"

# --- 4. essential reference data — seeded ONLY when absent ------------------
# A release initializer that unconditionally re-ran every reference seeder would
# overwrite operator changes to pricing config, payment methods, store settings and
# notification/telegram templates on EVERY deploy — explicitly forbidden ("future
# deployments must never overwrite prices, settings, passwords"). So each concept
# is seeded only if its table is still empty: a fresh production database gets its
# reference data exactly once, and a later release preserves whatever the
# operator has since edited. DatabaseSeeder / CatalogStructureSeeder are never run.
if ! REF_PRESENCE="$(php artisan tinker --execute='
  use Illuminate\Support\Facades\DB;
  use Illuminate\Support\Facades\Schema;
  $checks = [
    "RolesAndPermissionsSeeder"      => "roles",
    "PaymentMethodsSeeder"           => "payment_methods",
    "StoreSettingsSeeder"            => "store_settings",
    "PricingConfigSeeder"            => "price_lists",
    "NotificationTemplatesSeeder"    => "notification_templates",
    "TelegramTemplatesSeeder"        => "telegram_templates",
    "ContentDefaultsSeeder"          => "content_records",
  ];
  $out = [];
  foreach ($checks as $seeder => $table) {
      $present = Schema::hasTable($table) && DB::table($table)->count() > 0;
      $out[] = $seeder . "=" . ($present ? "set" : "empty");
  }
  echo implode(" ", $out);
' 2>/dev/null)"; then
  die "the reference-data probe failed — refusing to seed without knowing the current state"
fi
log "reference presence: $REF_PRESENCE"

seed_if_absent() {
  local seeder="$1" table="$2"
  if printf '%s' "$REF_PRESENCE" | grep -q "${seeder}=set"; then
    log "$seeder: '$table' already populated — skipped (operator data preserved)"
    return 0
  fi
  log "seeding $seeder (table '$table' empty)"
  php artisan db:seed --class="$seeder" --force --no-interaction 2>&1 | tail -3
}

seed_if_absent RolesAndPermissionsSeeder   roles
seed_if_absent PricingConfigSeeder         price_lists
seed_if_absent PaymentMethodsSeeder        payment_methods
seed_if_absent StoreSettingsSeeder         store_settings
seed_if_absent NotificationTemplatesSeeder notification_templates
seed_if_absent TelegramTemplatesSeeder     telegram_templates
seed_if_absent ContentDefaultsSeeder       content_records

# --- 5. caches, warmed once after the schema is final ----------------------
# config/route/event/view :cache OVERWRITE bootstrap/cache/* rather than append, so
# the frozen cache always reflects THIS release. This runs in the one-shot container
# BEFORE the symlink switch; rollback re-warms the target release's caches so the
# live cache never lags the live code (release-specific cache isolation).
log "warming production caches"
php artisan cache:clear --no-interaction >/dev/null 2>&1 || true
php artisan config:cache  >/dev/null
php artisan route:cache   >/dev/null
php artisan event:cache   >/dev/null
php artisan view:cache    >/dev/null 2>&1 || true
php artisan about --only=environment 2>/dev/null | head -12 || true

# --- 6. post-init assertions ----------------------------------------------
php artisan tinker --execute='
  use App\Models\{Role, Permission, PaymentMethod, NotificationTemplate, TelegramTemplate,
                  Product, Category, Brand, Order, User};
  printf("reference: roles=%d permissions=%d payment_methods=%d notification_templates=%d telegram_templates=%d\n",
    Role::count(), Permission::count(), PaymentMethod::count(),
    NotificationTemplate::count(), TelegramTemplate::count());
  printf("business : products=%d categories=%d brands=%d orders=%d users=%d\n",
    Product::count(), Category::count(), Brand::count(), Order::count(), User::count());
' 2>&1 | tail -2

log "release initialization complete"
