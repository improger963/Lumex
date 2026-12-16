# LUMEX Database Conventions

MySQL 8.4 LTS is the authoritative store for all persistent business and
financial records. Redis is never a primary store. These conventions bind
every migration and model added from Backend V1 onward.

## 1. Engine & charset

- InnoDB + `utf8mb4` / `utf8mb4_unicode_ci` enforced centrally
  (`config/database.php`: `'engine' => 'InnoDB'`, strict mode enabled).
- `sql_mode=STRICT_ALL_TABLES` via the strict connection setting — silent
  truncation is a bug, not a warning.
- Existing databases are never rebuilt: `make migrate` only;
  `migrate:fresh`/`reset`/`wipe` are prohibited on shared environments.

## 2. Migrations

- Laravel migrations are the single source of schema truth. A migration that
  has run in a shared environment is never edited — add a new one.
- Naming: `YYYY_MM_DD_HHmmss_create_orders_table.php`, actions in snake_case
  (`add_stock_index_to_warehouses_table`).
- Every migration must be reversible (`down()` drops exactly what
  `up()` created).
- V1 scope: framework tables only (users, password reset tokens, sessions,
  cache, jobs/failed jobs, personal access tokens). No commercial tables are
  created during the foundation phase, and no existing records are touched.

## 3. Tables & columns

- Table names: plural snake_case domain nouns (`products`, `stock_movements`).
- Primary keys: `id` — **string** (ULID/UUID-like) for business entities so
  frontend identifiers survive migration unchanged; auto-increment integer
  acceptable only for pure-junction/log tables without external ids.
- Column names: snake_case; booleans prefixed `is_`/`has_`; timestamps
  `created_at`/`updated_at` (UTC); `deleted_at` only with soft deletes.
- Enum-like columns use `string` + a PHP backed enum (`app/Enums`) with a
  DB-level `CHECK` where practical; never MySQL ENUM (migration friction).

## 4. Integrity

- Foreign keys always explicit: `foreignId('order_id')->constrained()
  ->cascadeOnDelete()` (or `restrictOnDelete()` when history must survive).
  Deletion of referenced rows must be impossible or blocked, never silent.
- Unique constraints for every natural key: slug, code, email,
  `(warehouse_id, product_id)` stock rows, idempotency `operation_id`.
- Composite indexes mirror real query patterns (admin filters, storefront
  listings); no speculative indexes.
- Referential integrity is verified in feature tests per slice (FK violation
  → `409 CONFLICT` mapping in the API layer).

## 5. Money & exact arithmetic

- Monetary values are integer minor units (`amount_luma`, AMD 1/100) or
  fixed-precision `decimal(14,2)`/`decimal(10,4)` for rates — never
  `float`/`double` in columns, casts, or PHP arithmetic on authoritative
  values.
- Calculations use integer/BCMath arithmetic; rounding happens only at
  presentation boundaries.
- Currency code stored alongside cross-currency records (`AMD` default,
  `config('lumex.currency')`).

## 6. Concurrency, locking, idempotency

- Optimistic concurrency: mutable business rows carry an integer `version`;
  updates inside the transaction compare `expectedVersion` and throw
  `VERSION_CONFLICT` (409) — mirrors the frontend contract
  (`client/src/services/operationCore.ts`).
- Pessimistic row locks (`SELECT … FOR UPDATE` via `lockForUpdate()`) only
  for hot decrement paths (stock reservation, counters) inside
  `DB::transaction()`.
- Idempotent mutations: client-supplied unique `operationId` persisted in
  the same transaction as its effects; replays return the original receipt
  (`replayed: true`) instead of re-executing.
- Multi-write business operations always run inside one
  `DB::transaction()`; jobs/events dispatched inside it are delivered only
  after commit (`after_commit` — see docs/backend/ARCHITECTURE.md §11).

## 7. Soft deletion & history

- Soft deletes where business history matters (products, orders, customers,
  content): `deleted_at` + `SoftDeletes`; unique constraints stay active for
  soft-deleted rows only when re-use of the key is legal — otherwise partial
  uniqueness is enforced in the Action layer.
- Append-only ledgers (`stock_movements`, `financial_adjustments`,
  `audit_logs`) are never soft-deleted or updated; corrections are new
  rows referencing the original.

## 8. Timestamps & time zones

- All storage in UTC (`APP_TIMEZONE=UTC`). Display/scheduling timezone
  `Asia/Yerevan` is applied in the presentation layer
  (`config('lumex.business_timezone')`) — never baked into stored values.
- Scheduled activation windows (promotions, content) stored as UTC
  `starts_at`/`ends_at`.

## 9. Models

- Eloquent directly — no repository wrappers. Relationships, casts and
  scopes on the model; business rules in `app/Domain` + Actions.
- `protected $fillable` permissively is forbidden — explicit per model.
- Casts: datetime accessors, enums via `cast` to `app/Enums` classes,
  money as integer accessors with named mutators.
- Strict Eloquent is on outside production (`Model::shouldBeStrict`).

## 10. Localized content

- Admin-authored product/category/CMS text lives in `name_hy`,
  `name_ru`-style columns (or JSON translation tables when V2 needs more):
  authored content is preserved verbatim, never auto-translated or
  overwritten by seeds.

## 11. IndexedDB migration policy

- The frontend IndexedDB schema (demo mode) is a behavioral reference, not
  a DDL source: stores map to *normalized* MySQL tables per domain, with
  derived data (caches, client-computed totals) recomputed server-side.
- Demo/seed records are never imported as real commercial data.
- Future imports run as idempotent artisan commands: dry-run mode, chunked
  transactions, per-row receipts, string ids preserved exactly.

## 12. Catalog schema (V3 — added)

Backend V3 introduces 17 catalog tables that follow every convention above:
localized content lives in concrete `*_translations` tables with
`unique(entity_id, locale)` (never JSON name blobs), money is integer minor
units (`base_price_minor`, `cost_price_minor`, `price_delta_minor`), each mutable
row carries a `version` column for optimistic concurrency, and `AttributeType`
values are stored in **typed** columns (`value_text/number/bool/option_id/multi`)
rather than a serialized blob. The `category_attribute` binding uses an inherent
composite primary key (modeled as a non-incrementing `CategoryAttribute`). The
full table map and invariants are in
[CATALOG_ARCHITECTURE.md](./CATALOG_ARCHITECTURE.md).

## 13. Inventory & procurement schema (V4 — added)

Backend V4 adds 18 tables (9 inventory, §4 of
[INVENTORY_ARCHITECTURE.md](./INVENTORY_ARCHITECTURE.md); 9 procurement, §3 of
[PROCUREMENT_ARCHITECTURE.md](./PROCUREMENT_ARCHITECTURE.md)) that follow every
convention above. Two departures are deliberate and documented:

- `inventory_movements` uses a **UUID primary key** (`$incrementing = false`,
  `$keyType = 'string'`, a `creating` hook assigns the id) because the ledger is
  append-only and back-referenced by `foreignUuid` columns such as
  `inventory_adjustments.movement_id`; it has no `updated_at`.
- Quantities are **exact `decimal(14,3)`** strings handled through
  `App\Support\Qty` (bcmath) — never floats — while money stays integer minor
  units (`avg_cost_minor`, `unit_cost_minor`, `unit_price_minor`, PO totals).

Polymorphic sellable identity is the `(sellable_type, sellable_id)` pair (§04 of
[INVENTORY_ARCHITECTURE.md](./INVENTORY_ARCHITECTURE.md)); `product_id` /
`variant_id` redundancies are FK-constrained and kept in lockstep by the engine.
Document numbers (`po_number`, `receipt_number`, `return_number`, transfer and
count references) are unique and sequence-derived; mutable rows carry `version`;
supplier/PO/receipt/return heads record actors and lifecycle timestamps. The
full table maps and invariants are in
[INVENTORY_ARCHITECTURE.md](./INVENTORY_ARCHITECTURE.md) and
[PROCUREMENT_ARCHITECTURE.md](./PROCUREMENT_ARCHITECTURE.md).

## 14. Pricing & promotion schema (V5 — added)

Backend V5 adds **21 tables** (five migrations, `2026_12_16_002000`–`002400`) that
follow every convention above — integer minor-unit money, `decimal(14,3)`
quantities via `App\Support\Qty`, `version` on mutable rows, UTC timestamps,
actor/lifecycle auditing:

- **Price lists** — `price_lists`, `price_list_items`, `volume_price_tiers`,
  `customer_pricing_assignments` (per-customer/group eligibility, §08).
- **Promotions** — `promotions` + `promotion_targets`/`_conditions`/`_benefits`/
  `_translations`/`_usages` (§12–§17).
- **Coupons** — `coupons`, `coupon_targets`, `coupon_reservations` (UUID hold, §19),
  `coupon_redemptions` (V6 ledger).
- **Commercial results** — `price_quotes`/`price_quote_items` (owner re-read by
  `public_id`), `pricing_revisions` (single-row monotonic revision stamped on every
  quote), `price_history` (append-only base-price ledger, §25),
  `tax_configurations` (§21), `price_bulk_operations`/`_items` (§30).

Prices live as integer `*_minor` columns; a sellable's effective base is
`products.base_price_minor` + `product_variants.price_delta_minor`, overridable by
an explicit `price_list_items.unit_price_minor`. Sellable identity reuses the
`(sellable_type, sellable_id)` polymorphic pair. Full table maps and invariants:
[PRICING_ARCHITECTURE.md](./PRICING_ARCHITECTURE.md) and
[PROMOTION_ARCHITECTURE.md](./PROMOTION_ARCHITECTURE.md).
