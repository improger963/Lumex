# LUMEX Backend Architecture — V3 Catalog & Product Management

This document describes the **catalog domain as actually implemented** in Backend
V3. It complements (does not replace) the V1 foundation conventions in
[ARCHITECTURE.md](./ARCHITECTURE.md) and reuses the V2 identity/RBAC/audit/
localization plumbing described in [API_CONVENTIONS.md](./API_CONVENTIONS.md) and
[DATABASE_CONVENTIONS.md](./DATABASE_CONVENTIONS.md). Where a rule here differs
from a generic default, the rule here wins for the catalog domain.

Reference spec: `LUMEX BACKEND V3 — CATALOG & PRODUCT MANAGEMENT` (§05–§30).

---

## 1. Scope & boundaries

V3 delivers the **authoritative product catalog**: hierarchical categories,
brands, products with localized content, dynamic typed attributes, variants,
media, relationships, the public storefront read API, the full admin CRUD API,
CSV/JSON import & export, Redis read caching and Reverb broadcast — all behind
the existing RBAC + audit + request-context + AR/RU localization stack.

What V3 deliberately does **not** own:

- **Inventory / stock** is Backend **V4**. No endpoint fabricates a quantity,
  `inStock`, or availability flag. `published` ≠ `available` (§07 / §23).
- **Authoritative pricing / promotions / discount math** is Backend **V5**. V3
  stores a base price and a (confidential) cost as integer minor units only; it
  never computes campaign pricing (§22).
- **Frontend application code.** V3 preserves the response shapes the existing
  React `client/src/services` already consumes; it changes no client files.

Laravel 12, PHP 8.5, MySQL 8.4, Redis 7.4, Sanctum, Reverb. No new frameworks,
no Elasticsearch/Meilisearch, no Sail, no duplicate Docker services.

---

## 2. Layering

The catalog follows the project-wide thin-controller flow:

```
Route (middleware) → Form Request → Controller → Action / Service → Model → API Resource
                                          │
                                          └→ CatalogEvent → audit listener + Reverb broadcast
```

- **Controllers** never touch Eloquent query logic beyond read projections; every
  *mutation* delegates to a single-purpose **Action** in `app/Actions/Catalog`.
- **Actions** own invariants (uniqueness, depth, lifecycle, versioning), run
  inside `DB::transaction`, then emit an audited after-commit event and bust
  caches **after** the commit.
- **Services** (`app/Services/Catalog`) hold the reusable read engines shared by
  public and admin surfaces.
- **Resources** (`app/Http/Resources`) are the only serialization path — no raw
  model is ever returned, so confidential columns cannot leak.

### 2.1 Cross-cutting write concern

`App\Actions\Catalog\Concerns\RecordsCatalogMutation` is a trait used by every
write Action. It provides:

- `emit()` — dispatches a single `CatalogEvent` carrying the audit record,
  broadcast hint, changed fields, actor, target and `lumex_request_id`.
- `guardVersion()` / `bumpVersion()` — optimistic concurrency on the integer
  `version` column (409 `VERSION_CONFLICT` on a stale write).
- `toMinor()` — major AMD → integer luma via `App\Support\MoneyParser`.

Centralizing these keeps the ~18 Actions consistent and prevents a forgotten
audit or cache-bust.

---

## 3. Data model (17 tables)

All tables follow `DATABASE_CONVENTIONS.md`: InnoDB, `utf8mb4`, integer
`bigIncrements` ids unless a composite key is inherent, snake_case columns,
integer minor-unit money, `version` for concurrency, and `created_by` /
`updated_by` audit FKs where an operator action mutates business state.

### Categories (§05)

| table | purpose |
|---|---|
| `categories` | self-referencing hierarchy (`parent_id`, `depth`, `sort_order`, `is_active`, `is_published`, `archived_at`, `version`) |
| `category_translations` | concrete FK + `unique(category_id, locale)`; `name`, `description`, seo trio |

Rules enforced in `UpsertCategory` / `DeleteCategory`:
- depth bounded by `config('lumex.catalog.max_depth')` (default 4) → `MAX_DEPTH`;
- a node cannot become its own descendant → `CIRCULAR`; parent must exist/active
  → `INVALID_PARENT`;
- deleting a category that still holds products is refused unless a valid
  `reassignTo` survivor is supplied → `CATEGORY_IN_USE`; the public read side only
  ever exposes `published()` ancestors.

### Attributes (§09 / §10)

| table | purpose |
|---|---|
| `attribute_definitions` | `code`, `type` (7 enum types), `unit`, `is_filterable`, `is_comparable` |
| `attribute_translations` | localized `label` / `unit_label` |
| `attribute_options` | accepted values for `select` / `multi_select`, optional `color_hex` |
| `attribute_option_translations` | localized option label |
| `category_attribute` | per-category technical bindings, composite PK (`category_id`, `attribute_definition_id`) + `is_required`, `is_filterable`, `sort_order` — modeled by `CategoryAttribute` (`$incrementing = false`) |
| `product_attribute_values` | **typed storage**: `value_text`, `value_number`, `value_bool`, `value_option_id`, `value_multi` (json) — never a single blob |

`App\Support\AttributeValueResolver` routes a raw input value to the correct typed
column based on the definition's `AttributeType`, validating against the
category's bound definitions (`UNKNOWN_ATTRIBUTE`, `INVALID_ATTRIBUTE_VALUE`,
`UNKNOWN_ATTRIBUTE_OPTION`). Select values are checked against `attribute_options`
— specs are never invented server-side.

### Products & children (§07 / §08 / §11 / §12 / §13)

| table | purpose |
|---|---|
| `products` | `sku` (unique), `slug` (unique, stable on rename), `manufacturer_model`, `barcode`, `gtin`, category/brand FKs, `base_price_minor`, `cost_price_minor` (confidential), `unit`, `package`/`dimensions` (json), `status` enum, `is_featured`, `sort_order`, `published_at`, `version`, `created_by`/`updated_by` |
| `product_translations` | localized name/description/seo |
| `product_variants` | sellable color/finish/size identity, `combination_key` (unique per product), signed `price_delta_minor`. Stock is **not** here (V4) |
| `product_images` | typed media (`primary/gallery/technical/detail`), localized alt, real stored path, dimensions |
| `product_relations` | 6 directed types (`related/accessory/compatible/replacement/complementary/required_component`), `is_directional`, `is_verified`, `compatibility_notes` (json), `verification_source` |

Identifiers (§08): SKU is globally unique (`SKU_TAKEN` on collision), follows the
`LX-…` house convention, and a slug rename never rewrites an already-published
canonical slug.

Variants (§11): duplicate combination for one product → `DUPLICATE_VARIANT`; a
variant SKU must also be unique. Price delta is signed and stored in luma.

Media (§12): `AddProductImage` accepts either an upload or a reference to an
already-stored asset; it validates the file really decodes as an image
(`getimagesize`), generates a safe filesystem path (client filenames never
reach disk), and stores localized alt text. `DeleteProductImage` is
reference-aware — a shared asset still used elsewhere is detached, not
physically removed — and preserves the existing `LumexImage` handling.

Relationships (§13): self-reference → `SELF_REFERENCE`; duplicate
(source, target, type) edge → `DUPLICATE_RELATION`; compatibility claims are only
surfaced publicly when `is_verified`.

### Imports (§19)

| table | purpose |
|---|---|
| `product_imports` | run metadata: `mode`, `status`, counters, `initiated_by`, timestamps |
| `product_import_rows` | per-row `payload`, `status` (`pending/created/updated/invalid/skipped`), preserved `errors`, resolved `product_id` |

---

## 4. Money (§22)

Money is **always** integer minor units server-side (1 AMD = 100 luma) via
`App\Domain\Money`; `App\Support\MoneyParser` converts the major-unit values that
arrive from HTTP/CSV. No floats, never a rounded-off cost. The base price and the
optional cost delta on a variant are the only price columns V3 writes — campaign
pricing is V5.

---

## 5. Confidentiality — cost never leaks (§07 / §24)

Cost price is defended at **every** layer so it cannot appear on any public or
under-privileged path:

1. `ProductRequest::prepareForValidation()` strips `costPrice` unless the actor
   holds `products.costPrice`.
2. `Product::$hidden` hides `cost_price_minor` by default.
3. `ProductResource` only resolves the cost block when built with `$admin = true`,
   which controllers set strictly from `canPermission('products.costPrice')`.
4. `UpsertProduct` gates the cost write on the same permission.
5. `RecordCatalogAudit` redacts cost keys from the audit payload.
6. `CatalogEvent` broadcast hints exclude cost.
7. `ExportProducts` appends cost/source columns only for a `products.costPrice`
   holder.
8. `CatalogCache` must never be handed a cost-bearing projection.

---

## 6. Read engines

`App\Services\Catalog\CatalogQueryService` builds one N+1-free query shared by the
public storefront (`publishedOnly = true`) and the admin directory
(`publishedOnly = false`). Search (§16) is deterministic MySQL — exact SKU >
exact manufacturer model > `LIKE` on localized name/brand/category, using a
`CASE` relevance `ORDER BY` with a stable secondary key. No full-text infra.

`App\Services\Catalog\CatalogFilterService` computes category-scoped facets
(brands, filterable attribute definitions with available options, price range,
per-option counts) with a handful of aggregates. Previously removed
delivery-related catalog filters are intentionally not restored (§17).

Sorting & pagination (§18): whitelisted sorts only
(`relevance/price_asc/price_desc/newest/featured`); `featured` is merchandising,
distinct from best-selling; deterministic secondary `id` prevents page drift;
envelope is the shared `PaginatedResource` (`{items,page,pageSize,total,totalPages}`).

---

## 7. HTTP surface

### Public (`/api/v1/catalog/*`, no auth — §14)

| method | path | notes |
|---|---|---|
| GET | `/products` | published, filtered, paginated |
| GET | `/products/{identifier}` | by slug, SKU or id |
| GET | `/products/{identifier}/related` | verified relations only |
| GET | `/categories` · `/categories/{identifier}` | published tree / node |
| GET | `/brands` · `/brands/{identifier}` | published brands |
| GET | `/search` | MySQL localized search |
| GET | `/filters` | category facets |

All public responses go through non-admin Resources; supplier/cost fields are
structurally absent and no stock is fabricated.

### Admin (`/api/v1/admin/catalog/*`, `auth:sanctum` + `active` + `can.permission:*` — §15)

| resource | capability | endpoints |
|---|---|---|
| products | `products` | list / create / show / update / `POST {id}/status` / `POST products/bulk` |
| variants | `products` | nested list / create / update / delete |
| media | `products` | list / add / remove images |
| relations | `products` | list / attach / detach |
| attributes + options | `products` | full CRUD (no attribute policy — inherits the products grant) |
| categories | `categories` | full CRUD + `PUT categories/reorder` + `PUT {id}/attributes` (full sync) |
| brands | `brands` | full CRUD (referenced brand deactivates rather than deletes) |
| imports | `products` | `POST imports` (202) / `GET imports` / `GET imports/{id}` |
| exports | `products` | `GET exports` (CSV/JSON download) |

Mutations authorize via the relevant Policy and audit inside their Action.
Controllers are under `app/Http/Controllers/Api/V1/Admin`; the public controller
is `app/Http/Controllers/Api/V1/CatalogController`.

---

## 8. Import (§19) & Export (§20)

**Import** (`StartProductImport` → `ProductImporter` → `ProcessProductImport`
job): the upload is stored on the private disk and parsed to `product_import_rows`
(a dry-run persists only validation results — a preview). The queued job applies
`pending` rows in bounded transactions of `config('lumex.catalog.import_batch_size')`
on the Redis-backed `imports` queue. Guarantees: idempotent (only `pending` rows
applied, so a retry never double-creates); never auto-publishes (rows land as
`draft`); never silently clobbers (an update writes only the columns a row
carries); duplicate SKUs within the file are flagged; remote source/image URLs
are scheme- and internal-host-validated (`UNSAFE_URL`); no stock is touched.

**Export** (`ExportProducts`): streams a LUMEX-format CSV (UTF-8 BOM so Excel
reads Armenian/Russian) or JSON. Every cell passes a formula-injection guard
(`= + - @` and control chars are neutralised). Confidential columns are
permission-gated (§5). The export action is audited; row contents are never
logged.

---

## 9. Caching (§24) & realtime (§25)

`App\Support\CatalogCache` uses versioned keys. Each family
(`product/category/brand/attribute/filters/search`) has a counter; `forgetFamily`
bumps it so every derived list/search key misses in O(1) without a `SCAN`. TTLs
come from `config('lumex.catalog.cache.*')` and are bounded. Invalidation is
called by Actions strictly **after** the DB commit, so a stale publication state
can never be re-cached, and cost-bearing projections are never cached.

`CatalogEvent` (extends `DomainEvent`, `$afterCommit = true`, implements
`ShouldBroadcast`) carries both the audit record and the broadcast payload.
Admin-only events go to a `PrivateChannel('admin')`; storefront-relevant ones to a
public channel. Payloads contain ids + invalidation hints only, never cost. The
frontend keeps its existing query-invalidation contract; events are not
duplicated and never broadcast raw secrets.

---

## 10. Localization (§28)

Machine error codes are stable and language-independent; the human message is
resolved from `lang/{hy,ru,en}/catalog.php` (`errors.*`, `attribute.*`,
`import.*`, `export.filename`) with identical key sets across all three locales.
Armenian is the primary storefront locale with English as the framework fallback.
Localized content (names, descriptions, labels, alt, seo) lives in the
`*_translations` tables and is read via the `HasTranslations` trait, which returns
every configured locale so a single cached projection serves all languages.

---

## 11. Verification

`cd server && php artisan test` includes `tests/Feature/CatalogContractTest.php`
covering: draft hidden from public until published; public detail never exposes
cost; duplicate SKU refused; incomplete product cannot be published; category
depth bounded; stale-version update refused (409); and the public facet contract.
The seeder (`CatalogStructureSeeder`, categories + attributes only — never
products/prices/stock) is exercised by the full suite's migrate+seed path and was
verified against a scratch SQLite DB.
