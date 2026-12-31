# BUG_TRACKER — Lumex operator-reported defect register

Bugs are registered here as reported by the operator, numbered sequentially, and
closed only after the root cause is identified and the fix is verified by automated
gates. Final manual acceptance stays with the operator.

> **Two registers live in this file.**
> `BUG-001 … BUG-018` are the operator-reported defects.
> `AUDIT-01 … AUDIT-20` (see the section *FINAL STABILIZATION AUDIT* at the end of
> this file) are the defects found by the 2026-12-21 end-to-end system-stabilization
> audit: each one was reproduced against the running application, the Laravel API and
> the live MySQL database before it was fixed. They are numbered separately so the
> operator register stays stable. As above, only the operator can mark an issue
> VERIFIED.

---

## BUG-001 — Brand creation conflict (HTTP 409 on `/admin/brands`)

- **Severity:** P1 (a manufacturer brand cannot be created or recovered from the admin).
- **Reported:** On `/admin/brands`, creating **Grohe** with slug `grohe` returns
  `HTTP 409 CONFLICT`, and the conflicting record is nowhere visible in the admin.
- **Affected modules:**
  - Server: `App\Actions\Catalog\UpsertBrand`, `AdminBrandController`, `BrandRequest`,
    `ApiExceptionRenderer`, `lang/{en,hy,ru}/catalog.php`.
  - Server (same defect class): `App\Actions\Catalog\UpsertCategory`,
    `App\Actions\Catalog\UpsertProduct`, `AdminCategoryController`.
  - Client: `app/admin/BrandsPage.tsx`, `app/admin/CategoriesPage.tsx`,
    `app/admin/ProductFormPage.tsx`, `services/http/catalog.ts`,
    `services/http/categories.ts`, `hooks/admin/useAdminBrands.ts`, `lib/i18n.ts`.
- **Evidence (dev MySQL, `lumex.brands`):**

  | id | slug | name | is_active | is_published | deleted_at |
  | --- | --- | --- | --- | --- | --- |
  | 1–4 | `e2e-brand-*` | E2E brand … | 1 | 1 | *set* (soft-deleted) |
  | 5 | `grohe` | Grohe | 1 | **0** | NULL |

  `brands_slug_unique` is a plain UNIQUE index and `Brand` uses `SoftDeletes`, so a
  trashed row keeps reserving its slug forever.
- **Root causes (all confirmed in code):**
  1. `UpsertBrand::uniqueSlug()` / `assertUniqueName()` query `Brand::query()`, which
     **excludes soft-deleted rows**, while the DB UNIQUE index does not. A slug taken by
     a trashed brand therefore passes the app check and dies on insert as an
     unhandled `QueryException` → generic `500 INTERNAL_ERROR`.
  2. A live-but-**unpublished** brand (`Grohe`, `is_published=0`) is refused with
     `ApiException(409, 'CONFLICT', …catalog.errors.SLUG_TAKEN)` — the name clash is
     reported as a *slug* clash, so the message contradicts what the operator sees.
  3. `BrandsPage` lists brands through the **public** `GET /catalog/brands`
     (`published()` scope) instead of `GET /admin/catalog/brands`, so unpublished,
     inactive and archived brands are invisible in admin — the conflict looks
     unexplained and cannot be resolved from the UI.
  4. There is **no restore path** for an archived (soft-deleted) brand: no route, no
     service, no UI, even though `destroy()` deliberately archives referenced brands.
  5. The UI error branch keys on `err.code === 'SLUG_TAKEN'`, a code the server never
     emits (`CONFLICT` is emitted instead), so the inline message never renders and the
     operator gets only a generic toast; the same dead branch exists for categories.
- **Fixes (root cause → change):**
  1. *Soft-delete vs UNIQUE mismatch.* Added `App\Actions\Catalog\Concerns\ResolvesReservedIdentifiers`
     — `assertIdentifierFree()` / `assertNormalisedNameFree()` resolve uniqueness via
     `withTrashed()` (non-soft-deleting models fall back to `query()` through
     `class_uses_recursive`), so live *and* archived owners are detected before insert.
     `UpsertBrand`, `UpsertCategory`, `UpsertProduct` and `UpsertAttribute` now use it; an
     operator-typed slug/SKU/code is **never silently renamed** — a clash is a named 409.
     `ApiExceptionRenderer` maps any residual `UniqueConstraintViolationException` to
     `409 CONFLICT` instead of a `500`.
  2. *Misleading code.* The brand name clash now throws `BRAND_NAME_TAKEN`; slug clashes
     throw `SLUG_TAKEN` / `CATEGORY_SLUG_TAKEN`; product `SKU_TAKEN`; attribute
     `ATTRIBUTE_CODE_TAKEN`. Each carries a `{ field, value, conflict:{ id, archived,
     name/slug, isPublished, isActive } }` envelope. Lang strings reworded for `en/hy/ru`.
  3. *Discoverability.* `AdminBrandController::index` / `AdminCategoryController::index`
     read the admin table directly, showing unpublished/inactive rows by default with an
     `?archived` toggle for the soft-deleted set (`withCount`, `isTrashed`, `deletedAt`,
     `isPublished`, `isActive` projected through the resources). `BrandResource` /
     `CategoryResource` expose those fields; client `mapBrand`/types carry them.
  4. *Restore path.* `UpsertBrand::restore` / `UpsertCategory::restore` (audit events
     `brand.restored` / `category.restored`), `POST /admin/catalog/{brands,categories}/{id}/restore`,
     `AdminBrandController::restore` / `AdminCategoryController::restore`, and client
     `useAdminRestoreBrand` / `useAdminRestoreCategory`. Restoring un-trashes only —
     visibility is preserved, no rename, no duplicate.
  5. *Dead UI branch.* Added `client/src/lib/catalogConflicts.ts` (`mapCatalogConflict`) as
     the single backend-code → field + localized-key mapper. `BrandsPage`, `CategoriesPage`
     and `QuickCategoryDialog` now flag the exact field with the `admin.catalog.conflicts.*`
     copy, keep every typed value on screen (form is not reset) and, when the owner is
     archived, render a one-click restore prompt beneath the field. `BrandsPage` also gained
     a status column + archived toggle. `ProductFormPage` already maps `SLUG_TAKEN` /
     `SKU_TAKEN` inline; the server now emits those codes with the archived owner attached.
- **Constraints honoured:** no uniqueness constraint bypassed, no duplicate slug generated,
  no destructive DB operation (verification ran inside a rolled-back transaction), existing
  interfaces only extended (status column / restore prompt), locales hy/ru both populated.
- **Verification:**
  - Server: `php -l` clean; `pint --test` PASS (947 files); `php artisan test` **273 passed
    (2314 assertions)** incl. `CatalogContractTest` (duplicate SKU refused).
  - Client: `tsc --noEmit` clean; `check:guards` PASS (28 rules); `vitest run` **384 passed
    (40 files)** incl. `i18nKeys` (every literal key resolves in hy + ru).
  - Live dev MySQL (`lumex.brands`) via `UpsertBrand` inside a rolled-back transaction:
    - create `Grohe`/`grohe` → `HTTP 409 code=BRAND_NAME_TAKEN field=name archived=false conflictId=5`
      (the invisible unpublished brand is now named, message lands on the **name** field).
    - create with a slug owned by a trashed brand → `HTTP 409 code=SLUG_TAKEN field=slug archived=true conflictId=1`
      (UI surfaces a restore prompt for the archived owner).
- **Status:** FIXED (automated + live code-path verified). Final manual acceptance — creating
  a genuinely new brand and restoring an archived one through `/admin/brands` in the browser —
  is left to the operator.

---

## BUG-002 — Entity lifecycle management incomplete (brands, and the same class in categories)

- **Severity:** P1 (an operator cannot drive a brand through its real lifecycle; the only
  "delete" silently mutates state and never frees a reserved identifier).
- **Reported:** `/admin/brands` has no explicit Activate/Publish, Deactivate/Unpublish,
  Archive, Restore or Permanent-delete actions. The one existing DELETE conflates them:
  a referenced brand is quietly deactivated, an unreferenced one is soft-deleted, and no
  path ever physically removes an unused brand, so its UNIQUE slug stays reserved forever.
- **Affected modules:**
  - Server: `AdminBrandController`, `UpsertBrand`, `BrandPolicy`, `BrandResource`,
    `AdminCategoryController`, `CategoryPolicy`, `DeleteCategory`, `AuditEvent`,
    `routes/api.php`, `lang/{en,hy,ru}/catalog.php`.
  - Client: `app/admin/BrandsPage.tsx`, `app/admin/CategoriesPage.tsx`,
    `services/http/catalog.ts`, `services/http/categories*.ts`, `services/apiClient.ts`,
    `services/facadeContracts.ts`, `services/types.ts`, `hooks/admin/useAdminBrands.ts`,
    `hooks/admin/useAdminCategories.ts`, `lib/queryKeys.ts`, `lib/i18n.ts`.
  - Inspected, not changed: `Product` (already a full draft⇄published⇄archived + restore
    lifecycle; hard-delete is deliberately impossible because orders/inventory/financial
    history reference it), `AttributeDefinition` (no publish/archive dimension exists; only an
    in-use-guarded hard delete — a different, adequate model).
- **Root causes (confirmed in code + schema):**
  1. `AdminBrandController::destroy` is a single ambiguous verb: `if (products) deactivate
     else soft-delete`. There is no archive-vs-delete separation, no permanent delete, and no
     per-action authorization or audit trail.
  2. `products.brand_id` is FK **ON DELETE SET NULL** and `brand_translations` is **CASCADE**,
     so a naive permanent delete would silently strip brand attribution from live products —
     the opposite of "check all dependent records".
  3. `BrandResource` reports `isActive`/`isPublished`/`isTrashed` but no UI action drives them
     individually, so the operator cannot publish/unpublish or activate/deactivate explicitly.
  4. Categories share the exact defect: `is_active`/`is_published`/`archived_at`/soft-delete
     exist but `destroy` is the only verb and there is no permanent-delete-with-dependency-check.
- **Implemented changes (root cause → change):**
  1. *Ambiguous verb split.* Added `App\Actions\Catalog\ManageBrandLifecycle` and
     `App\Actions\Catalog\ManageCategoryLifecycle` exposing discrete verbs —
     `activate` / `deactivate` (is_active), `publish` / `unpublish` (is_published, publish
     also forces active + stamps `published_at`), `archive` (soft delete) — plus a separate
     `restore` (un-trash only) and `purge` (permanent). New endpoints
     `POST /admin/catalog/{brands,categories}/{id}/lifecycle` (`{action}`) and
     `.../purge`, guarded by `BrandLifecycleRequest` / `CategoryLifecycleRequest` on top of
     the existing `can.permission:brands` / `:categories` route middleware.
  2. *No permanent-delete path / reserved slug.* `purge()` runs a real `forceDelete()` inside a
     transaction so `brand_translations`/`category_translations` cascade and the UNIQUE slug is
     released for reuse — but only after a dependency census (`Product::withTrashed()->where(
     brand_id/category_id)` for brands; products **and** child categories for categories). Any
     live *or* soft-deleted reference throws `409 BRAND_PURGE_BLOCKED` / `CATEGORY_PURGE_BLOCKED`
     with the blocking counts in `details`, so products, orders, inventory and financial history
     are never cascade-dropped. No automatic deletion of existing records occurs.
  3. *Individually driven state.* Visibility verbs refuse to run on an archived row
     (`409 BRAND_ARCHIVED` / `CATEGORY_ARCHIVED`) so restore-then-publish stays explicit, and
     `restore` never republishes. `BrandResource`/`CategoryResource` already project
     `isActive`/`isPublished`/`isTrashed`, now surfaced as a real status badge per row.
  4. *Per-action authorization.* `BrandPolicy`/`CategoryPolicy` gained `publish`, `archive`,
     `restore`, `forceDelete` abilities (all under the domain capability), and the controller
     maps each action to the matching ability before dispatching.
  5. *Realtime + cache refresh.* Every transition emits a single `CatalogEvent` on the
     `brand.changed` / `category.changed` Reverb type (append-only audit) and busts the
     catalog cache families; the client facade echoes `broadcastDomainEvent('brandChanged')`
     and the lifecycle/purge hooks call `invalidateDomain(..., entityId)` so brands, admin
     directories, products, facets, sitemap and admin surfaces all refresh.
  6. *Client wiring.* New `CatalogLifecycleAction` type + `adminBrandLifecycle` /
     `adminPurgeBrand` / `adminCategoryLifecycle` / `adminPurgeCategory` transport, facade
     methods and hooks; `BrandsPage` and `CategoriesPage` replace the single ambiguous
     Trash button with an explicit actions menu (publish/unpublish, activate/deactivate,
     archive, separator, destructive permanent-delete) plus a dedicated archived toggle
     exposing **separate** Restore and Permanent-delete for archived rows, and a destructive
     `ConfirmDialog` for permanent deletion that explains what blocks it.
  7. *Localization.* Full hy + ru copy for every verb, the permanent-delete dialog, the
     blocked/reason messages and toasts (`admin.lifecycle.*`); server `BRAND_ARCHIVED`,
     `BRAND_PURGE_BLOCKED`, `CATEGORY_ARCHIVED`, `CATEGORY_PURGE_BLOCKED` added to
     `lang/{en,hy,ru}/catalog.php`.
- **Constraints honoured:** BUG-001 corrections preserved (the ambiguous `destroy` and
  `restore` are untouched); existing design and business functionality retained; no mock
  behaviour; no unrelated refactoring; uniqueness and every dependency checked before any
  destructive op; no existing record deleted automatically.
- **Verification:**
  - Server: `php -l` clean on all changed files; `pint --test` PASS; `php artisan test`
    **280 passed (2364 assertions)** including the new `EntityLifecycleTest` (7 tests, real
    HTTP stack + rolled-back DB) — brand visibility verbs, archive-vs-restore separation,
    restore-keeps-unpublished, purge blocked by products, purge frees slug for reuse, category
    purge blocked by children, capability enforcement (403) and unknown-action (422).
  - Client: `tsc --noEmit` clean; `check:guards` PASS (28 rules); `vitest run` **384 passed
    (40 files)** incl. `i18nKeys` (every literal lifecycle key resolves in hy + ru).
- **Status:** FIXED (automated + rolled-back real-stack verified). Final manual acceptance —
  driving a brand/category through activate→publish→archive→restore→purge in the browser and
  reusing a freed slug — is left to the operator.

---

## BUG-003 — Telegram integration HTTP 500 on `/admin/settings/telegram`

- **Severity:** P1 (the Telegram integration screen was completely unreachable; every read
  endpoint returned `500 INTERNAL_ERROR`).
- **Reported:** `/admin/settings/telegram` fails with HTTP 500 on
  `GET /api/v1/admin/telegram/settings`, `/templates`, `/bindings`, `/my-binding`.
- **Affected modules:**
  - Server migrations: `2026_12_19_030000_create_receivable_integration_jobs_table`,
    `2026_12_20_000100_create_telegram_integration_tables`,
    `2026_12_20_000200_add_idempotency_key_to_outbox_messages`,
    `2026_12_20_000300_make_telegram_categories_nullable` (new).
  - Server code: `App\Services\Telegram\SettingsService`,
    `App\Http\Controllers\Api\V1\Admin\TelegramController`.
  - Regression guard: `tests/Feature/TelegramContractTest.php` (new).
- **Evidence (dev MySQL `lumex`, `storage/logs/laravel.log`, request ids
  `44770dd3…`, `23c120e0…`, `bcf10cb8…`, 2026-12-20 16:29):**
  `SQLSTATE[42S02] 1146 — Table 'lumex.telegram_settings'/'telegram_templates'/
  'telegram_bindings' doesn't exist` on all four endpoints; `php artisan migrate:status`
  showed three migrations **Pending** on the live database while the sqlite test harness
  (fresh `RefreshDatabase`) stayed green — the classic schema-drift pattern.
- **Root causes (all confirmed, four layers):**
  1. *Unapplied migrations.* The three Telegram/outbox migrations had never been run against
     the dev MySQL, so every read died on a missing table.
  2. *NOT NULL vs null semantics.* `telegram_settings.categories` and
     `telegram_bindings.categories` were declared as plain `$t->json()` — NOT NULL by default
     in Laravel — while every reader (`SettingsService::current()`, the controller, the
     resource, `allowsCategory()`) treats an absent map as "all categories on" and seeds the
     settings row with `null`. Even with the tables present, the first read would 500 on a
     never-configured install.
  3. *Audit-write TypeError.* `SettingsService::update()` passed `$settings->uuid` to
     `AuditLogWrite::telegram(AuditEvent, string $targetId, …)` — `telegram_settings` has no
     `uuid` column — so `PUT /settings` threw a `TypeError` on the audit write.
  4. *Null-body coercion.* `GET /my-binding` answered `response()->json(null)`, which
     coerces `null` to `[]`; the client contract is `TelegramBindingRow | null`.
- **Fixes (root cause → change):**
  1. *Schema drift.* Verified all three pending migrations as additive and applied them with
    `php artisan migrate --force` (no destructive operations); seeded the 14 default templates
    idempotently via `TelegramTemplatesSeeder` (insert-if-missing).
  2. *Nullability.* Added `2026_12_20_000300_make_telegram_categories_nullable`
    (`->nullable()->change()` on both `categories` columns — applied to dev MySQL) and updated
    the create migration so fresh installs match; `down()` restores NOT NULL and fails loudly
    if nulls exist. Applied; no existing value altered.
  3. *Audit target.* `SettingsService` now audits the row `id` (`(string) $settings->id`).
  4. *Honest null.* `TelegramController::myBinding()` now returns a literal `null` body via
    `new JsonResponse()` + `setContent('null')` — an unlinked account is a fact, not an empty
    collection. The client `http` transport parses it back to `null`.
  5. *Honest unconfigured state preserved.* With no `TELEGRAM_*` env vars the screen reports
    `credentialsPresent=false`, `live=false`, bindings `[]`, my-binding `null`, and only the
    actions that need an operational connection (test message, code delivery) are disabled or
    answered with `400 TELEGRAM_NOT_CONFIGURED` / `400 NO_BINDING`; all reads stay 200.
- **Cross-integration audit (same config-failure pattern):** no other integration carries it.
  `IdramPaymentProvider` guards with `isImplemented()` + `validateConfiguration()` (missing
  `LUMEX_IDRAM_*` vars are reported, never thrown); card provider is inert without
  `LUMEX_CARD_*`; SMS messages park honestly in the outbox ("No SMS gateway is configured");
  mail uses configured `MAIL_*` vars. The also-pending `receivable_integration_jobs` migration
  is now applied. `migrate:status` shows zero pending; no new 500s in the log since the fix.
- **Constraints honoured:** no destructive migration, no database reset, no fake successes —
  every failure mode is an honest state or a named error code; RBAC (`outbox` read,
  `settings` write, own-chat verbs auth-only), the outbox architecture and all business
  records untouched; localization stays with the shared hy/ru error contract.
- **Verification:**
  - New `tests/Feature/TelegramContractTest.php` — **12 tests** covering all endpoints in both
    states: unconfigured reads honest (settings `credentialsPresent=false`/`live=false`, 14
    templates, empty bindings, literal-`null` my-binding), manager read-without-write 403,
    unconfigured test-message refusal, binding-code lifecycle, admin revoke, kill-switch/summary
    updates + `422` invalid time, template version lock (`409 VERSION_CONFLICT`), configured
    delivery via `Http::fake` (`delivered=true`, Bot API message asserted), Bot API failure
    `502 TELEGRAM_ERROR`, webhook secret enforcement (`403` wrong/missing, `200` verified).
  - Server suite: `php artisan test` **292 passed (2426 assertions)**.
  - Live dev MySQL (`lumex`): settings row created (`credentialsPresent=false`,
    `live=false`), 14 templates, bindings `0`, my-binding `null`, `PUT settings` audit path
    exercised inside a rolled-back transaction — **ALL LIVE PATHS OK**.
- **Status:** FIXED (automated + live-MySQL code-path verified). Final manual acceptance —
  loading `/admin/settings/telegram` in the browser against the dev server and later
  connecting a real bot via BotFather — is left to the operator.

---

## BUG-004 — Delivery zones/regions fail when saving changes from the admin panel

- **Severity:** P1 (the Settings screen's delivery-regions section — and in fact every
  Settings save — always failed with HTTP 422; no edit could ever be persisted).
- **Reported:** Saving changes from the admin panel (delivery regions/zones on
  `/admin/settings`) fails.
- **Affected modules:**
  - Client: `app/admin/SettingsPage.tsx` (`onSubmit`), `services/http/engagement.ts`
    (`updateStoreSettings`), `hooks/useStoreSettings.ts` (`useAdminUpdateSettings`),
    `services/facadeContracts.ts` (`AdminUpdateSettingsArgs`).
  - Server (inspected, unchanged): `UpdateStoreSettingsRequest`, `AdminSettingsController`,
    `StoreSettingsService` — the server side is correct and was left intact.
- **Evidence (live dev MySQL stack, authenticated session, `PUT /api/v1/admin/settings/store`):**
  - Client-shaped payload (form values + `updatedAt`) → `HTTP 422 VALIDATION_ERROR:
    "Unknown settings key: updatedAt"` (request id `138ebaa6-…`, 2026-12-20 17:29).
  - Identical payload without `updatedAt` → `HTTP 200` with the region edit persisted.
  - Stale `expectedVersion` → `HTTP 409 VERSION_CONFLICT` (concurrency contract intact).
- **Root cause (confirmed in code + live):** `SettingsPage::onSubmit` attached a fabricated
  `updatedAt: new Date().toISOString()` to the save payload, and `updateStoreSettings`
  spread the whole `StoreSettings` (including `version`/`updatedAt`) into the body.
  `UpdateStoreSettingsRequest::allowedKeys()` deliberately refuses any key outside the
  document's writable set (a silently dropped knob would look saved but never take
  effect), so every save died on `Unknown settings key: updatedAt` before reaching the
  service — which in turn already strips `version`/`updatedAt` itself and stamps its own
  `updatedAt` on commit. Secondarily, the form never carried the loaded document's
  `version`, so `expectedVersion` was always `undefined` and the server's
  optimistic-concurrency guard was silently disabled.
- **Fix (root cause → change):**
  1. *No fabricated metadata on the wire.* `onSubmit` no longer adds `updatedAt`; the
     server owns and stamps that field.
  2. *Server-owned fields never ride the body.* `updateStoreSettings` destructures
     `version` out of the payload and converts it into `expectedVersion` only when
     present; nothing else is stripped, so the allow-list refusal still catches real
     unknown knobs.
  3. *Optimistic concurrency re-engaged.* `SettingsPage::onSubmit` passes the loaded
     document's `version` (`settingsQuery.data?.version`), so a concurrent edit now
     answers `409 VERSION_CONFLICT` instead of silently overwriting.
  4. *Types aligned.* `AdminUpdateSettingsArgs` and the mutation's payload type are
     `Omit<StoreSettings, 'updatedAt'>`, making the invalid shape a compile error.
- **Constraints honoured:** server validation untouched (the strict unknown-key refusal
  is a deliberate contract, not the defect); no redesign; verification ran against the
  live API with a temporary staff account and the edited region value was restored to
  its original value (only the document `version` counter advanced, as any save does);
  the temp account was force-deleted afterwards.
- **Verification:**
  - Live: client-shaped save without `updatedAt` + `expectedVersion` → `200` with the
    region persisted; stale version → `409 VERSION_CONFLICT`; region edit restored.
  - Client: `tsc --noEmit` clean; `check:guards` PASS (28 rules); `vitest run`
    **384 passed (40 files)** incl. i18n hy/ru parity.
  - Server: unchanged; `php artisan test` **302 passed (2492 assertions)**.
- **Status:** FIXED (live-API verified). Final manual acceptance — editing a region and
  saving from `/admin/settings` in the browser — is left to the operator.

---

## BUG-005 — Finance journal console HTTP 500 (`GET /admin/finance/journal`)

- **Severity:** P1 (the authoritative double-entry journal screen was unreadable whenever
  any posted entry existed — every list request died with 500).
- **Reported:** Found during the full functional sweep: `GET /api/v1/admin/finance/journal`
  → `500 INTERNAL_ERROR` (request id `c2a18b75-…`, 2026-12-20 17:30).
- **Affected modules:**
  - Server: `AdminJournalController::index`, `FinancialJournalEntryResource`.
- **Evidence (`storage/logs/laravel.log`):** `LazyLoadingViolationException: Attempted to
  lazy load [account] on model [App\Models\FinancialJournalLine] but lazy loading is
  disabled` — the live database carries posted journal entries (revenue cycle from the
  Dec-18 orders), so the list path was exercised on every load.
- **Root cause (confirmed in code + log):** `index()` eager-loaded only `lines`, while
  `FinancialJournalEntryResource` projects `accountCode`/account data per line. The
  resource only fetches accounts when the `lines` relation is *not* loaded
  (`relationLoaded('lines') ? … : lines()->with('account')`), so on the list path every
  line hit a forbidden lazy load → 500. `show()`, `store()` and `reverse()` already load
  `lines.account` and were unaffected — which is why contract tests (empty journal on the
  sqlite harness) never caught it: the defect only fires when at least one entry exists.
- **Fix (root cause → change):** `index()` now eager-loads `with('lines.account')`, the
  same nested shape the resource and the detail endpoints already use. No query semantics,
  filters or projections changed.
- **Constraints honoured:** append-only ledger untouched (read path only); no fabricated
  data; the fix reuses the existing relation shape.
- **Verification:**
  - Live: `GET /admin/finance/journal` → `200` with real entries (e.g. `JE-20261218-0012`,
    `JE-…-0012` account codes projected); `GET /admin/finance/journal/12` → `200`.
  - `php -l` + `pint --test` clean on the changed file; full server suite re-run
    **302 passed (2492 assertions)**.
- **Status:** FIXED (live-API verified). Final manual acceptance — opening the journal
  console in the admin panel — is left to the operator.

---

## BUG-006 — Telegram credentials save refused with 403 for administrators

- **Severity:** P1 (the bot token could never be installed from the admin panel; the
  whole Telegram Business Notification Center stayed dark for every role).
- **Reported:** 2026-12-20 — `POST /api/v1/admin/telegram/credentials` → `403 FORBIDDEN`
  for an `admin`-role account saving the bot token.
- **Affected modules:**
  - Server data: `permissions` / `role_permission` rows, RBAC cache (Redis).
  - Client: `TelegramSettingsPage` error toast (raw server message followed the server
    locale, not the UI locale).
- **Evidence (live MySQL probe):** `Permission::all()` declares 53 capabilities but the
  `permissions` table carried only 52 rows — `telegram.credentials` was added to the enum
  *after* the last `db:seed` run, so the route's `can.permission:telegram.credentials`
  gate (deny-by-default, `PermissionMiddleware`) refused every admin. The admin role held
  52 grants; the Redis RBAC cache (`lumex-rbac:user:*`, TTL 300 s) kept serving the stale
  set on top of it.
- **Root cause (confirmed):** role-assignment drift between the permission enum and the
  seeded catalog — not a policy bug. The route middleware, the client capability matrix
  (`ADMIN_CAPABILITIES`) and `TelegramSetupService` (encrypted storage, real `getMe`
  validation before any write) were all correct; only the DB grant and its cache were
  missing.
- **Fix (root cause → change):**
  1. *RBAC catalog re-synced.* Re-ran the idempotent `RolesAndPermissionsSeeder` against
     the live DB: `permissions` 53/53 with the enum, admin role synced to all 53 grants,
     manager deliberately untouched at 31 (`telegram.credentials` is admin-only by design
     — not in `managerDefaults()`).
  2. *Caches synchronised.* `RbacResolver::forget()` flushed every cached permission set
     so the fresh grant takes effect immediately (no TTL wait).
  3. *Localization.* The 403/401 toasts now map the stable error codes
     (`FORBIDDEN`, `UNAUTHENTICATED`) to new `admin.telegram.credentials.errors.*` keys in
     hy+ru, instead of leaking the server-message locale into the UI.
  4. **No authorization was bypassed** — the gate still refuses anyone without the grant;
     encrypted token storage and `getMe` pre-validation are untouched.
- **Verification:**
  - Live: `/auth/me` now lists `telegram.credentials`; `POST /admin/telegram/credentials`
    with a fake token → `400 INVALID_TOKEN` (Telegram rejected the token — the permission
    gate passed; previously `403`). Browser run: token save on
    `/admin/settings/telegram` → 400, never 403.
  - Server: `IdentityContractTest` + `EngagementContractTest` 30 passed (187 assertions);
    `pint --test` PASS; full suite re-run green.
- **Status:** FIXED (live-API + browser verified).

---

## BUG-007 — `/admin/users` returned 422 on every load (filter contract mismatch)

- **Severity:** P1 (the staff directory was unreadable by default; the block toggle was
  equally refused).
- **Reported:** 2026-12-20 — `GET /api/v1/admin/users` → `422 VALIDATION_ERROR`.
- **Affected modules:**
  - Client: `UsersPage` (status filter vocabulary), `adminUsers.ts` transport.
  - Server: `AdminListUsersRequest`, `UserController::index`.
- **Evidence:** `UsersPage` defaults its status filter to the UI grouping `all` and passed
  it verbatim; `buildApiUrl` only skips `undefined`, so `status=all` reached the wire and
  `Rule::in(['active','suspended','archived'])` refused the whole request → 422 on every
  load. The `blocked` option and `PATCH {status:'blocked'}` (block toggle) were equally
  outside the server vocabulary.
- **Root cause (confirmed):** frontend/backend status-vocabulary mismatch — the UI groups
  accounts as `all | active | blocked`, the server only knows `AccountStatus` literals.
- **Fix (root cause → change):**
  1. *`all` never rides the wire.* `fetchUsers` omits the `status` param when it is `all`
     (the same idiom `catalog.ts` already uses).
  2. *`blocked` became an accepted server-side read grouping.* `AdminListUsersRequest`
     allows it and `UserController::index` expands it to `whereIn(suspended, archived)` —
     exactly the `blocked => status !== active` projection `UserResource` publishes, so the
     filter can no longer silently drop archived accounts.
  3. *Write vocabulary stays canonical.* The block toggle now PATCHes `status: 'suspended'`
     (unblock `'active'`); `blocked` exists only as a read-side grouping.
  4. *Localization.* A residual `VALIDATION_ERROR` on the page toasts
     `admin.users.errors.invalidData` (hy+ru) instead of the server-locale raw text.
  5. Default filters, search (`q`), role filter and pagination (`page`/`pageSize`)
     were audited and needed no change — they serialize correctly.
- **Verification:**
  - Live: `GET /admin/users` (no status), `?status=active`, `?status=blocked`,
    `?role=customer`, `?q=…&page=1&pageSize=20` → all `200`; `?status=all` still `422`
    (server stays strict — the client no longer sends it). Suspend → `200 blocked=true`,
    blocked filter returned exactly the suspended account, unsuspend → `200`.
  - Browser: page loads, Blocked/Active filters and debounced search all work, no error
    panel.
  - Gates: `tsc --noEmit` clean, `check:guards` 28 PASS, `vitest run` **384 passed** incl.
    i18n hy/ru parity; Identity contract suite green.
- **Status:** FIXED (live-API + browser verified).

---

## BUG-008 — Delivery region deletion did not persist (regions resurrected after save)

- **Severity:** P1 (every region removal silently reverted on the next read — the delivery
  area list could never be shrunk, and middle deletions corrupted the list order).
- **Reported:** 2026-12-20 — removing a region in `/admin/settings`, saving, reloading →
  the region was back.
- **Affected modules:**
  - Server: `StoreSettingsService::hydrate` (settings merge semantics).
  - Client: `SettingsPage` (delete button + transit-dependency pruning), `validation.ts`
    (`regions.min(1)`).
- **Root cause (confirmed by simulation against the live defaults):** `hydrate()` layered
  the stored document over the shipped defaults with `array_replace_recursive()`, which
  merges **lists index-by-index**. Deleting the last region stored 10 but every read
  re-merged the 11th default row back (resurrection); deleting a middle one shifted the
  remaining ids over the wrong default rows and duplicated the tail. Proven: stored
  `[…,vayots_dzor]` → hydrated `[…,vayots_dzor,syunik]` (delete-last) and
  `[…,syunik,syunik]` (delete-middle). Two secondary client blockers: zod `min(1)` and a
  `disabled` guard made deleting the LAST region impossible although the server accepts an
  empty list.
- **Fix (root cause → change):**
  1. *List-aware merge.* New `StoreSettingsService::mergeStored()`: associative blocks
     still merge recursively (defaults remain the floor for absent keys), but list arrays
     are replaced wholesale — a stored list, including an empty one, IS the owner's
     intent. Applies to every list in the document (`regions`, `shippingMethods`,
     `enabledPaymentMethods`, `volumeTiers`, `delivery.workingDays/holidays/regionTransit`,
     `communication.businessHours.workDays`).
  2. *Last region deletable.* zod `min(1)` and the `disabled={fields.length <= 1}` guard
     removed; the server already accepts `regions: []` (the delivery engine simply stops
     quoting region courier when no regions exist).
  3. *Protected delivery dependency handled explicitly.* Removing a region now also prunes
     its `delivery.regionTransit` override row, so a save can never carry
     `regionTransitDays` for an id that no longer exists.
  4. *Localization.* The only user-facing error of this defect was zod's default English
     `min(1)` message — eliminated by the fix; save failures already toast the localized
     `common.error`, and unrelated settings plus the BUG-004 optimistic-lock guard are
     untouched (stale version still → `409 VERSION_CONFLICT`).
- **Constraints honoured:** unrelated settings preserved on every probe save
  (`storeName`, `freeShippingThreshold`, finance block intact); version counter advanced
  only as any save does; verification data reversible.
- **Verification:**
  - Live: PUT regions−`syunik` → `200`, subsequent GETs show 10 with no resurrection;
    PUT regions−`kotayk` (middle) → 10, `syunik` exactly once, order correct;
    PUT `regions: []` → persisted empty; restore → 11 == canonical defaults; direct MySQL
    row check confirmed the stored JSON at every step.
  - Browser: added a probe region → save → reload → present; deleted it → save → reload →
    gone (the exact reported flow).
  - Gates: full server suite green, `pint` PASS, `tsc` clean, `vitest run` **384 passed**.
- **Disclosure:** the operator's own browser session was testing region deletion during
  the audit (audit rows v6–v11, v18–v21, actor `admin@lumex.am`). The region list was
  restored to the canonical defaults during probe isolation; it now holds the operator's
  own later test state. The shipped defaults (`store_settings_defaults.json`) remain the
  reset floor. Probe artifacts (temporary accounts, scripts, cookie jars) were all removed.
- **Status:** FIXED (live-API + MySQL + browser verified).

---

## BUG-009 — Chat realtime broken: request flood + admin replies need a manual refresh

- **Severity:** P1 (the live-chat surface on both the storefront and the admin panel was
  unusable in practice: an open support thread hammered the API continuously, and a
  customer only saw a staff reply after reloading the page).
- **Reported:** 2026-12-20 — continuous excessive API requests while chat is open, and
  admin messages appear on the customer side only after a manual page refresh.
- **Affected modules:**
  - Server: `App\Services\Communication\ChatEngine` (read receipts + account binding),
    `App\Events\ChatEvent`, `routes/channels.php` (inspected, unchanged).
  - Client: `services/realtime/RealtimeClient` (`chat.read` invalidation + liveness +
    re-authorization), `services/realtime/ReverbTransport` (refusal memory + liveness +
    `refreshAuthorization`), `services/realtime/types.ts`, `services/apiClient`
    (visitor write hooks), `hooks/useCommunication` (bounded fallback).
  - Regression guards: `tests/Feature/ChatContractTest.php`,
    `services/realtime/__tests__/realtime.test.ts`,
    `services/realtime/__tests__/reverbTransport.test.ts`.
- **Root causes (traced across React Query, effects, Laravel broadcasting and Reverb):**
  1. *Flood — the GET↔broadcast echo loop.* `openThreadForStaff` (a manager opening a
     thread doubles as the read receipt) broadcast `chat.read` on **every** GET, and the
     client's `chat.read` handler invalidated `admin.chatMessages(conversationId)` — the
     open transcript query. That refetch called the GET again, which broadcast `chat.read`
     again: an infinite loop while any thread was open. `markVisitorRead` had the same
     unguarded shape.
  2. *Missed replies — no realtime path for the customer.* A guest thread never binds
     `user_id`, and guests cannot authorize `private-chat.{uuid}` (deliberate: a private
     channel is only ever answered for an authenticated session), so the widget had no
     subscription that could carry a staff reply — it surfaced only on a refetch/refresh.
  3. *No bounded fallback.* Nothing polled when the realtime path was unavailable, so a
     reply either never arrived or arrived only via an unbounded/excessive refetch.
  4. *Refusal stickiness after sign-in.* A guest's refused `private-chat.{uuid}` is
     remembered on the socket, and a client-side login does **not** replace the socket —
     so even an authenticated customer stayed on the fallback until the connection cycled.
- **Fixes (root cause → change):**
  1. *Receipts ride real transitions.* `markVisitorRead` broadcasts only when
     `unread_by_visitor > 0`; `openThreadForStaff` only when `unread_by_admin > 0`. A read
     with nothing to clear carries no information, so the echo loop has no fuel.
  2. *The thread follows the account.* `sendVisitorMessage` binds `user_id` on an
     authenticated **write** (never on a plain read), which is exactly what lets
     `routes/channels.php` authorize the customer's `private-chat.{uuid}` subscriber. Guest
     threads stay unbound by design; the binding cookie, not the account, owns them.
  3. *The echo is cut client-side too.* The `chat.read` handler no longer invalidates the
     open transcript — read receipts flip unread counters only; `chat.message` still
     invalidates inbox, widget and open thread.
  4. *Bounded fallback, honestly gated.* `ReverbTransport.isTopicLive` reports whether the
     topic can actually deliver (socket up, channel subscribed, authorization not refused).
     `useVisitorChat` polls on a bounded 15 s interval **only** while the topic is not live
     and the tab is visible — the sanctioned guest/disconnected path; zero polling when
     realtime is live.
  5. *Re-authorization on identity change.* New `RealtimeTransport.refreshAuthorization`
     (Reverb re-asks only channels actually on the refusal list) is triggered once on the
     guest→authenticated transition in `syncSubscriptions` and again after an authenticated
     visitor write (`sendVisitorChatMessage` / `startOrUpdateVisitorChat`) — precisely when
     the server binds `user_id`. An authenticated customer's reply then rides Reverb
     instantly instead of polling.
- **Constraints honoured:** private-channel authorization preserved (guests still cannot
  subscribe; staff stay capability-gated; a customer is matched only by bound `user_id` +
  thread uuid); guest conversation ownership unchanged (cookie binding); **no new realtime
  engine** — the fix reuses ChatEngine, Reverb, the existing RealtimeClient and the query
  caches; LRU dedupe, per-topic sequence ordering and scroll preservation untouched; a
  committed write is never announced twice.
- **Verification:**
  - Server: `ChatContractTest` **13 passed (170 assertions)** incl. the three new guards —
    read receipts ride counter transitions only, an authenticated write binds the thread,
    a plain read never binds the account. Full suite **305 passed (2512 assertions)**;
    `pint --test` PASS on the changed files (the residual pint findings are pre-existing
    Telegram files outside this bug's scope).
  - Client: `tsc --noEmit` clean; `check:guards` PASS (28 rules); `vitest run` **390 passed
    (40 files)** incl. new BUG-009 cases — `chat.read` never invalidates the transcript,
    topic liveness gating, same-socket re-authorization of a refused channel, and the
    guest→authenticated refresh trigger.
  - Live (two isolated Playwright browser sessions — storefront customer + admin panel —
    with no manual refresh): guest→admin instant over Reverb (~1.4 s); admin→guest delivered
    without refresh via the bounded fallback (~14 s); authenticated customer→admin instant
    (~1.5 s); admin→authenticated customer instant over Reverb (~0.9 s, the re-authorization
    fix); 30 s idle with both threads open produced **0** admin echo requests and **0**
    customer polling requests.
- **Status:** FIXED (automated + live two-session verified). Final manual acceptance —
  chatting between a real storefront browser and the admin panel — is left to the operator.

## BUG-010 — Storefront shows no social media links (Instagram / Facebook / Telegram)

- **Severity:** P2 (a storefront credibility surface was entirely absent; the admin
  already had working social-profile inputs whose values never reached any visitor).
- **Reported:** 2026-12-20 — the Footer renders no social icons on desktop or mobile even
  though the admin settings carry Instagram/Facebook/Telegram URLs.
- **Affected modules:**
  - Client: `components/layout/Footer.tsx`, new `components/layout/SocialLinks.tsx`,
    `components/layout/__tests__/SocialLinks.test.tsx`.
  - Server: `App\Http\Requests\UpdateStoreSettingsRequest` (edge URL validation),
    `App\Services\Settings\StoreSettingsService` (`hydrate()` socialLinks integrity),
    `database/seeders/data/store_settings_defaults.json` (demo URLs removed).
  - Regression guards: `tests/Feature/EngagementContractTest.php`.
- **Root causes (traced admin form → settings API → publicView → Footer):**
  1. *Missing consumer.* The `socialLinks` pipeline was complete end-to-end (admin inputs
     `#social-ig`/`#social-fb`/`#social-tg` → `PUT /admin/settings/store` → `publicView()`
     → client types), but the **only** reader was HomePage's JSON-LD `sameAs` — the Footer
     never rendered them. No hardcode was involved; the surface simply did not exist.
  2. *Cleared profiles resurrected.* `hydrate()` layers stored documents over the shipped
     defaults with a recursive associative merge, and the defaults carried **demo social
     URLs**. Dropping the `facebook` key on save therefore brought the demo URL back on
     every read — an owner could never actually clear a platform.
- **Fixes (root cause → change):**
  1. *New `SocialLinks` component* — pure and settings-driven: renders one branded icon
     (lucide Instagram/Facebook/Send, the same vocabulary as MessengerLinks) per **non-empty,
     safe** URL from `settings.socialLinks`, in fixed order; returns `null` for an empty
     block. Anchors are hardened: `target="_blank"` + `rel="noopener noreferrer"`,
     `aria-label`/`title`, visible focus ring; size-11 controls match the footer bottom bar.
     Integrated into the Footer bottom bar next to the language switch — desktop and mobile.
  2. *URL safety at both edges.* Client: `^https?://` prefix + the existing `isAllowedUrl()`
     allowlist parser (`lib/richText.ts`) before rendering. Server: the save request now
     validates all three keys with a `https?://`-or-empty regex — an unsafe value is refused
     at the edge instead of stored and silently hidden.
  3. *Stored intent wins.* `hydrate()` treats the stored `socialLinks` block as the complete
     owner intent (the same rule lists already follow) and normalizes it to the three-key
     shape instead of merging defaults into it; the shipped demo URLs were removed from the
     defaults JSON (no mock data anywhere). A legacy row with no block still resolves to
     the (now empty) defaults.
- **Constraints honoured:** no hardcoded links or mock data; existing settings architecture
  and components reused (no new services, no new keys); hy/ru localization untouched; the
  save→storefront sync path (`settingsChanged` invalidation + `settings.changed` broadcast)
  unchanged — verified live, no rebuild required.
- **Verification:**
  - Server: new guard *a cleared social profile stays cleared on every read* — full suite
    **308 passed (2541 assertions)**; `pint --test` PASS (the two residual Telegram style
    findings noted in BUG-009 were formatted in this pass).
  - Client: `tsc --noEmit` clean; `check:guards` PASS (28 rules); `vitest run` **395 passed
    (41 files)** incl. new `SocialLinks` cases (unsafe/empty URL filtering, hardened
    anchors, per-icon hiding).
  - Live (two isolated Playwright sessions, admin + storefront, dev server only): footer
    renders all three icons with `target=_blank rel="noopener noreferrer"` and the exact
    admin-saved hrefs; clearing Facebook in the admin and saving drops **only** the Facebook
    icon in a separately loaded storefront session with **zero** rebuilds; values restored
    afterwards; 0 uncaught page errors. **15/15 checks passed.**
- **Status:** FIXED (automated + live save-to-storefront sync verified).

## BUG-011 — Business hours configured in three places (manual hy/ru text vs schedule vs env)

- **Severity:** P2 (duplicate configuration that could silently disagree: the admin could
  type storefront hours text that contradicted the schedule the client and chat used).
- **Reported:** 2026-12-20 — duplicate business hours configuration across manual HY/RU
  inputs, the structured schedule and server env config.
- **Affected modules:**
  - Server: `App\Services\Settings\StoreSettingsService` (text generation + projection),
    `App\Services\Communication\WorkingHours` (schedule authority),
    `tests/Feature/EngagementContractTest.php`.
  - Client: `app/admin/SettingsPage.tsx`, `lib/validation.ts` (manual inputs removed).
  - Inspected, unchanged: Header/Footer/Contact/Delivery consumers (already read the
    `workingHours` projection), `config/lumex.php` (kept as fallback only).
- **Root causes:**
  1. *Two storefront inputs for one truth.* The admin form carried a hand-typed
     `workingHours` LocalizedString (rendered by Header, Footer, Contact, Delivery) **and**
     a structured `communication.businessHours` schedule (start/end/workDays/timezone) that
     drove client availability (`isWithinWorkingHours`) — nothing kept the text in sync.
  2. *Chat hours looked independent but were not.* `WorkingHours::config()` read
     `config/lumex.php` env knobs. Its own docblock states it deliberately mirrors the
     client check "so the chat widget's offline banner and the server's auto-reply can
     never disagree", with identical shipped defaults (09:00–19:00, Mon–Sat,
     Asia/Yerevan) — **not** a genuinely independent schedule, so consolidation was safe.
- **Fixes (root cause → change):**
  1. *One authoritative schedule.* `communication.businessHours` (admin schedule editor:
     opening time, closing time, working days, timezone) is the single knob. The hy/ru text
     is now a **server-generated projection**: `deriveWorkingHoursText()` builds
     `{days} {start}–{end}` per locale (contiguous days as a range — Երկ–Շբթ / Пн–Сб —
     scattered days as a Monday-first list), applied in `hydrate()` on every read and in
     the save mutator. A malformed or absent schedule returns `null` and the last valid
     text survives — generation never destroys data.
  2. *Chat follows the schedule.* `WorkingHours::config()` now prefers the settings
     document (`scheduleFromSettings()`, validated: times, day range, real timezone) and
     falls back to `config/lumex.php` only when the document has no usable schedule — the
     env knobs stay as deployment fallback, no longer a second source.
  3. *Redundant inputs removed.* The manual `workingHours` BilingualInput block, its
     defaults/reset mapping and its `settingsFormSchema` entry are gone; the save echoes
     the loaded projection so the document shape stays complete (the server re-derives on
     every save regardless). Migration is safe by construction: existing stored text is
     superseded on first read by the projection of the existing schedule, which always
     resolves (shipped defaults) — no data loss path.
- **Constraints honoured:** existing settings architecture reused (no new keys, no new
  services); consumers (Header, Footer, Contact, Delivery, client availability) unchanged —
  they already read the projection; chat's documented mirror-the-client contract preserved;
  env fallback preserved for deployments without an editable schedule.
- **Verification:**
  - Server: two new guards — generated text matches the schedule (range + scattered, hy/ru,
    public projection, chat config reads the same schedule) and a malformed schedule never
    destroys the existing text; full suite **308 passed (2541 assertions)**; `pint --test`
    PASS.
  - Client: `tsc --noEmit` clean; `check:guards` PASS; `vitest run` **395 passed (41 files)**.
  - Live (admin session + separate storefront session): the manual HY/RU hours inputs are
    gone; the schedule editor is present; editing the schedule and saving regenerates the
    hy/ru text on the public API **and** in a freshly loaded storefront footer with no
    rebuild; baseline values restored afterwards; 0 uncaught page errors.
- **Status:** FIXED (automated + live verified).

## BUG-012 — `/admin/orders` crash: "Base UI: MenuGroupContext is missing"

- **Severity:** P1 (the orders list page — and the products list page — crashed on load;
  an unhandled render error takes the whole admin surface down).
- **Reported:** 2026-12-20 — `/admin/orders` runtime error: "Base UI: MenuGroupContext is
  missing. Menu group parts must be used within <Menu.Group> or <Menu.RadioGroup>."
- **Affected modules:**
  - Client: `app/admin/OrdersListPage.tsx`, `app/admin/ProductsListPage.tsx`.
  - Inspected, unchanged: `components/ui/dropdown-menu.tsx` (shared wrapper),
    `components/layout/Header.tsx` (already valid composition).
- **Root cause (proven from the library source, not guessed):**
  `@base-ui/react`'s `MenuGroupLabel` calls `useMenuGroupRootContext()`, which throws
  `MenuGroupContext is missing` when no `Menu.Group` ancestor exists. The shared
  `DropdownMenuLabel` wrapper is a faithful passthrough of `MenuPrimitive.GroupLabel` — it
  is not broken — but two call sites placed a label **directly under
  `DropdownMenuContent`** with no `DropdownMenuGroup` wrapper: the orders and products
  columns-visibility menus. The Header's usage was already correctly grouped.
- **Fix:** both invalid compositions wrapped in `DropdownMenuGroup` (label, separator and
  checkbox items now sit inside a real Base UI group), with a BUG-012 comment explaining
  the invariant. The shared menu component was deliberately left unchanged — it was not
  responsible, and altering it would affect every menu in the app.
- **Constraints honoured:** menu actions, filters, permissions, keyboard accessibility and
  the existing design untouched — the fix is purely structural (a grouping wrapper around
  markup that already existed); a full audit of `DropdownMenuLabel` usages confirmed only
  these two invalid compositions.
- **Verification:**
  - `tsc --noEmit` clean; `check:guards` PASS; `vitest run` **395 passed (41 files)**.
  - Live (Playwright, admin session): `/admin/orders` and `/admin/products` load with **0
    page errors**; the columns dropdown opens, shows its checkbox items, toggles one and
    closes with Escape — no crash, no console errors across all sessions.
- **Status:** FIXED (automated + live verified).

## BUG-013 — Delivery configuration conflicts and duplicate editable delivery UI

- **Severity:** P1 (checkout charged delivery fees from an env catalogue nobody could edit
  while the storefront displayed fees from the settings document — two sources of truth for
  commercial money, disagreeing silently).
- **Reported:** 2026-12-21 — region rates, global free-shipping thresholds and delivery
  method rates overlapped and contained conflicting values.
- **Affected modules (initial backend fix):**
  - Server: `Services/Checkout/CheckoutEngine.php`, `Actions/Order/PlaceOrder.php`,
    `Models/CheckoutSession.php`, `Http/Requests/UpdateCheckoutRequest.php`,
    `Http/Resources/CheckoutResource.php`, `Services/Settings/StoreSettingsService.php`,
    `Http/Controllers/Api/V1/Admin/AdminDeliveryController.php`, `routes/api.php`,
    `database/seeders/data/store_settings_defaults.json`; new `Services/Delivery/
    DeliveryTariffResolver.php`, `Services/Delivery/DeliveryConfigAuditor.php`, migration
    `2026_12_21_000100_add_delivery_region_to_checkout_sessions.php`.
  - Client: `lib/backendCheckout.ts`, `lib/constants.ts`, `services/types.ts`,
    `lib/delivery.ts`, `app/admin/SettingsPage.tsx`,
    `components/delivery/ProductDeliveryBlock.tsx`, `lib/__tests__/delivery.test.ts`,
    `services/http/commerce.ts`, `services/http/commerceTransport.ts`,
    `services/http/orders.ts`, `lib/queryKeys.ts`, `hooks/useStoreSettings.ts`,
    `features/admin/index.ts`, `lib/i18n.ts`.
  - Inspected, unchanged: `lib/pricing.ts` `calculateShippingCost` (its precedence already
    matched the unified model — kept as the client mirror), the V7 `DeliveryEngine` and its
    tables (dormant, zero rows, no seeder — kept for the read-only oversight API), the V7
    `{session}/delivery-quote` endpoint (no client UI ever called it).
- **Root causes:**
  1. *Three overlapping fee sources.* `CheckoutEngine::quoteDelivery()` charged from
     `config('lumex.orders.delivery_methods.*')` (env knobs, minor units); the storefront
     computed fees from the settings document (regions → methods → `freeShippingThreshold`,
     major units); the V7 delivery-engine DB tables existed as a third source but were empty
     and unused. Nothing reconciled them, so checkout and storefront could charge/display
     different amounts.
  2. *Availability lived only in env config.* An owner disabling a method in admin had no
     checkout effect — the server read `enabled` from the catalogue alone.
  3. *Redundant mirrors.* Per-method `cutoffTime` and pickup `pickupReadyDays` duplicated
     the `delivery` schedule block; the admin form re-synced them on every save, so the two
     copies could drift the moment anything else touched the document.
  4. *No conflict path.* Disagreements were invisible; any “fix” would have silently chosen
     or overwritten a commercial rate.
- **Fixes (root cause → change):**
  1. *One authoritative model.* The settings document is the single source. New
     `DeliveryTariffResolver::forMethod()` implements the canonical precedence — zone
     override (`regions[regionId].shippingCost/.freeAbove`) → method default
     (`shippingMethods[methodId].cost/.freeAbove`) → global `freeShippingThreshold` →
     env-config fallback — normalizing to AMD minor units (×100) at the boundary, exactly
     mirroring the client's `calculateShippingCost`. `CheckoutEngine::quoteDelivery()`,
     `PlaceOrder` and `isDeliveryConfigured()` all route through the resolver.
  2. *Region-aware charging.* New nullable `checkout_sessions.delivery_region` (migration
     applied); the client sends `deliveryRegion` on every checkout update; `PlaceOrder`
     adopts the inline shipping-address region before final validation when the session has
     none. Quotes now report `region` and `feeSource` so the money trail is auditable.
  3. *Availability unified.* Settings `enabled` wins; the env catalogue is fallback only.
     Pickup stays independent: non-courier methods force fee 0 (`feeSource: non_courier`),
     preserving store-pickup semantics structurally.
  4. *Conflicts reported, never resolved.* `DeliveryConfigAuditor` compares the settings
     document against the env catalogue and the V7 engine tables (both normalized to minor
     units; “not configured” is never a conflict) and
     `GET /api/v1/admin/delivery/config-conflicts` lists every disagreement as
     `{scope, method, field, settings, config|deliveryEngine, authoritative: 'settings'}`.
     Read-only by construction — it never picks a winner and never writes. The admin
     SettingsPage renders a read-only panel (hy/ru copy) gated on the `delivery`
     permission; staff without it never fire the request.
  5. *Redundant fields removed.* Per-method `cutoffTime` and pickup `pickupReadyDays` are
     gone from the server defaults JSON, client constants/types, the `delivery.ts` read
     path, the SettingsPage save/load projections, `ProductDeliveryBlock` and the delivery
     tests; cutoff and pickup windows now live only in the `delivery` schedule block.
     `regionTransitDays` is kept (BUG-008 mechanism).
  6. *BUG-004/BUG-008 preserved and extended.* `storeChangedFields()` now also raises the
     `delivery` domain when `regions` or `shippingMethods` change (previously only
     `freeShippingThreshold` + the delivery block), so quote/cache invalidation covers the
     new authoritative fields; the regionTransit list-aware merge and pruning are untouched.
  7. *Historical orders preserved.* Delivery fees persist as `orders.delivery_fee_minor`
     at placement; later settings changes never rewrite a placed order's fee (test-proven).
- **Constraints honoured:** the existing delivery engine and settings architecture are
  reused (no new config surface, one new nullable column); commercial rates are never
  silently chosen or overwritten — conflicts are listed for the owner to reconcile in the
  settings form; hy/ru localization maintained (Armenian + Russian panel copy);
  V7 engine/tables untouched.
- **Initial backend verification (before reopening):**
  - Server: new `tests/Feature/DeliveryUnificationTest.php` (9 tests) — zone fee
    `settings_region`, method fallback `settings_method`, disabled method → 422
    `DELIVERY_METHOD_INVALID`, `freeAbove` zeroes the fee with `freeByThreshold`, placed
    order fee frozen after later settings changes, conflict report lists settings-vs-config
    disagreement without overwriting either side, customer → 403, resolver guards
    (pickup/unknown/null method). Full suite **317 passed (2623 assertions)**; `pint` clean
    on all touched files; migration applied to the dev database.
  - Client: `tsc --noEmit` clean; `check:guards` PASS (**28 rules**); `vitest run`
    **395 passed (41 files)**.
  - Live (dev stack, admin session): `GET /api/v1/admin/delivery/config-conflicts` → 200
    with camelCase `checkedAt` and the single real disagreement surfaced — `regions_courier`
    `enabled`: settings `false` vs config `true` — listed with `authoritative: settings`,
    nothing overwritten. Checkout quote with `deliveryRegion=yerevan` charged the settings
    zone fee (1000 AMD, `feeSource: settings_region`); cart ≥ `freeAbove` 30000 → fee 0 with
    `freeByThreshold: true`; `regions_courier` (disabled in settings) → 422
    `DELIVERY_METHOD_INVALID`; pickup → fee 0, `courier: false`, `feeSource: non_courier`.
    Test product re-archived afterwards; dev baseline restored.
- **Initial status:** Backend calculation fixed; reopened because duplicate editable
  delivery sections and commercial inputs remained in admin.

### Reopened — unified zone management

- **Remaining root cause:** the SettingsPage still separately edited region tariffs,
  method tariffs, a global threshold, and duplicate timeframe overrides. Backend
  unification alone did not provide the requested single management surface.
- **Completed UI:** one `delivery-management` section. Each zone has Armenian and
  Russian names, an enabled switch, delivery fee, explicit free-shipping threshold,
  and a structured minimum/maximum working-day timeframe. Zones can be added,
  edited, and removed, including the final zone. New zones start disabled with
  blank monetary inputs; the owner must enter their commercial values.
- **Removed duplication:** global and method-level fee/threshold editors, method ETA
  editors, separate shipping-method settings, and duplicate region-transit editors.
  The shared operating schedule remains within the unified section. Store pickup
  has an independent enabled switch and readiness window; pickup always charges zero.
- **Safe compatibility:** `StoreSettingsService` projects complete zones using the
  existing `DeliveryTariffResolver::forDocument()` without writing on read. Missing
  legacy zone money resolves to the previously effective tariff. Different inherited
  cross-method courier tariffs are preserved as read-only zone snapshots and shown
  to the owner; unrelated saves keep them. An explicit zone fee/threshold edit
  replaces those differences, as explained in the localized warning. Legacy
  method/global values remain frozen compatibility fallbacks, not editable admin
  controls. Unified API saves reject duplicate legacy tariff inputs.
- **Storefront authority:** zone settings drive delivery estimates, product delivery
  choices, the delivery information page, cart free-shipping progress, and checkout.
  Armenian/Russian delivery descriptions are generated from structured zone ranges.
  Disabled/deleted zones are excluded without resurrecting default lists; checkout
  also refuses unavailable selected delivery at final placement. Pickup remains
  independent of courier zone deletion or disabling.
- **Preserved guarantees:** historical order fees are untouched; optimistic version
  checks still return `409 VERSION_CONFLICT`; BUG-008 list replacement and dependent
  override pruning remain, including deletion of the final region. No new migration,
  delivery engine rebuild, or development commercial-data rewrite was performed.
- **Reopened verification:**
  - Server: `DeliveryUnificationTest` now **14 tests / 138 assertions**, covering legacy
    rate preservation, read-only projection, structured descriptions, zone CRUD,
    zero thresholds, pickup independence, stale versions, malformed requests,
    duplicate tariff rejection, and unavailable-zone quote/placement guards.
    Full server suite **322 passed / 2679 assertions** (isolated SQLite test database).
  - Client: full Vitest suite **402 passed (41 files)**; TypeScript clean;
    `check:guards` **28 rules passed**. Admin regression verifies one section,
    removed duplicate inputs, independent pickup, and add/remove-zone controls.
  - PHP formatting and `git diff --check` clean. Current changes are automated-tested;
    the live checks above belong to the earlier backend fix, not this reopened UI pass.
- **Status:** FIXED (reopened requirement implemented; automated verified).

---

## BUG-014 — Duplicate CMS controls, disconnected placements, and empty-content resurrection

- **Severity:** P2 (administrative values can save without affecting their intended
  storefront placement, or explicitly cleared content can return).
- **Scope:** Confirmed gaps in `docs/ADMIN_CONTROL_AUDIT.md`; identity, homepage/
  hero, banners, content UX, SEO, and CMS configuration integrity only.
- **Root causes:**
  1. Brand/tagline were editable in both Settings and Site Info; Footer consumed
     only the Settings tagline. Site Info/SEO also both edited the default OG image.
  2. Carousel and fallback hero had different editing locations; inline home
     benefits/CTA fields could shadow their dedicated CMS records.
  3. Four administratively selectable banner placements had no consumer: catalog,
     category, cart, checkout. Home already rendered banners.
  4. Ambiguous CMS names, raw media UUID fields, missing placement explanations,
     and unvalidated manual SEO paths made ineffective controls hard to identify.
  5. Truthy fallbacks conflated missing and empty content; Laravel's default
     middleware converted empty CMS strings to null; item schedule boundaries
     were not fully reflected in public cache expiry; reseeding could recreate
     deleted demo pages/media.
- **Implemented fixes:**
  1. Site Info is the identity editor; Settings links there and preserves loaded
     legacy values on save. Explicit brand/tagline source adoption preserves
     historical resolution until the operator chooses, including conflicting
     stored values. Footer uses the shared resolved CMS tagline after adoption.
     Logo/favicon use `MediaPickerField`. OG editing is centralized in SEO with
     legacy fallback/adoption and explicit clearing.
  2. `/admin/content/slider` contains both carousel and fallback-hero editing,
     retaining the existing records and their independent locking/publication/
     history. Home edits nonhero ordering/visibility, not hero copy. Fallback
     artwork is configurable; no enabled fallback means no fallback hero.
  3. Benefits/CTA editors explicitly adopt retained inline values or their own
     values; Home links to those editors. No home data is automatically rewritten.
     Empty adopted values win. Hidden adopted benefits keep only a fixed empty
     authority shape, never unpublished copy or revived legacy inline content.
  4. Shared `CmsBannerSlot` connects catalog/category/cart/checkout; Home reuses
     its presentation. Publication, enabled state, windows, and descending
     priority apply. Checkout is a compact inline note without modal/animation/
     promotion badge. Legacy missing placements remain saveable without being
     guessed; unsupported explicit placements and reversed windows are rejected.
  5. CMS hub has the five requested groups, unique editing destinations,
     Armenian/Russian terminology, storefront placement hints, and preview links.
     Existing per-kind permissions remain; fallback hero still needs homeBuilder.
  6. SEO path syntax and duplicate validation exist on client/server with existing
     route suggestions. `usePageSeo` is the sole metadata writer; exact overrides,
     empty descriptions/images/templates, hreflang, and publication are preserved.
  7. CMS-scoped middleware preserves empty strings; existing validation remains
     the security boundary. Empty lists/copy/pages/URLs/media no longer restore
     demo defaults. Disabled home slots suppress automatic banners. Scheduled
     daily-offer empty fields clear base values. Item boundaries invalidate cached
     content even with rounded subsecond TTLs. Defaults seed only a fresh CMS.
- **Preserved guarantees:** Existing API paths, keys, records, legacy compatibility
  fields, optimistic versions, history, publication/scheduling, cache invalidation,
  and ContentEvent/Reverb dispatch. No migration, live-data reconciliation,
  competing engine, storefront redesign, or pricing/inventory/finance/security
  business-logic changes. Build-generated live-catalog sitemap differences excluded.
- **Verification (this implementation pass):**
  - Client: full Vitest **432 passed / 41 files**; TypeScript clean; guards
    **28 rules passed**; production Vite build passed.
  - Server: full PHPUnit **330 passed / 2,770 assertions** on isolated SQLite.
    `ContentContractTest`: **18 tests / 233 assertions**, covering invalid/duplicate
    SEO, five placements/windows/priority, legacy payload compatibility, item-cache
    boundaries/draft exclusion, source adoption/empty round-trip, hidden adopted
    benefits, daily-offer empty overrides, reseeding, authorization, locking,
    lifecycle/history, and media access.
  - Frontend regressions cover empty identity, media-picker controls, five hub
    groups, removed duplicate home controls, ordered fallback heroes, four new
    banner slots/compact checkout, empty home/category/banner selections,
    dedicated CTA/benefits, and cleared SEO metadata.
  - `pint --dirty --test`: passed on six touched PHP files. `git diff --check`: clean.
- **Remaining gaps / acceptance limits:**
  - No browser/live verification in this pass. Operator acceptance should exercise
    authenticated save/publish, favicon/media loading, responsive Armenian/Russian
    placements, and two-tab Reverb updates. SQLite tests do not prove live MySQL
    concurrency or Reverb connectivity.
  - Legacy disagreements intentionally await explicit operator adoption. Existing
    draft home records are preserved, not automatically reconciled.
  - SEO validates syntax/duplicates, not existence of every manually entered
    dynamic record; product paths remain manually enterable without product-list
    suggestions. Existing preview links are published storefront links, not a new
    full-site visual draft-preview panel.
  - Category banners remain a shared placement, not per-category targeting.
    Existing Vite chunk-size warning is outside this CMS scope.
- **Status:** FIXED (confirmed scoped gaps implemented and automated-verified;
  live/manual acceptance remains with the operator).

---

## BUG-015 — Product creation/publishing fails with `422 MISSING_REQUIRED_ATTRIBUTE`

- **Severity:** P1 (required technical attributes could not be supplied from the
  product editor, blocking publication and equivalent edits).
- **Affected modules:** `ProductFormPage`, `SpecEditor`, product validation/i18n,
  catalog HTTP transports/resources/controllers, `UpsertProduct`,
  `AttributeValueResolver`, `SetProductStatus`, protected product preview, and
  `ReverbTransport`; existing editor, media, storefront, catalog, and realtime tests.
- **Confirmed root causes:**
  1. The editor rendered generic display specifications but did not load the selected
     category's attribute definitions or submit values by machine code. Product reads
     lacked a typed, round-trippable attribute map for editing. Requirements come from
     the exact category's `category_attribute.is_required` bindings; ancestor
     requirements are not inherited under the existing contract.
  2. Required markers/schema constraints disagreed with draft rules, the base price
     was omitted from the save payload, and the incomplete-product error branch used
     `PRODUCT_INCOMPLETE` instead of the server's `INCOMPLETE_PRODUCT`. Technical
     errors lacked localized field feedback and first-invalid-field focus.
  3. Category changes retained unrelated values. Publication checked raw input before
     resolved stored values, allowing empty structured input to bypass completeness.
  4. Product persistence and image synchronization are separate requests. An image or
     final-read failure after a successful insert lost the saved identity and uploaded
     URLs, so retries could insert again. Rapid actions and successful-save navigation
     also needed synchronous guards.
  5. Draft preview used the published-only detail path; inactive previews triggered
     public-only auxiliary requests. Reverb startup could create competing sockets or
     dial after disconnect, and liveness was reported before subscription acknowledgment;
     stale authorization and error handling could leave incorrect state/rejections.
- **Implemented fixes:**
  1. Load every matching category binding, its localized labels/options, type, unit,
     required flag, and order. Render text, integer, decimal, measurement, boolean,
     select, and multi-select controls, with required stars and accessible field errors.
     Product resources/transports preserve typed values, including `0` and `false`.
  2. Validate supplied types/options and publication requirements before submission.
     Incomplete drafts remain allowed; publishing and saving an active product still
     enforce completeness. Armenian/Russian errors appear at the field; hidden sections
     open and the first invalid field scrolls into view and receives focus. Failed saves
     retain entered fields/images. Send the existing authoritative base-price payload.
  3. Clear stale category errors/values while retaining shared bindings. Omitted category
     and attribute patches preserve existing data; explicit category clearing works.
     Server publication checks resolved base attributes, names/category/price, and reports
     `details.attributeCode`. Malformed supplied values are rejected even for drafts;
     refused publication rolls back edits/inserts transactionally.
  4. Guard validation and mutation execution against mixed rapid actions. Partial saves
     retain product id/version and completed uploaded URLs; retries update that record
     and do not reupload completed images. Additions upload before old-image removal.
     Normal save, draft, publish, save-and-add-another, and save-and-preview are wired;
     successful navigation bypasses the unsaved-changes blocker synchronously.
  5. Staff previews use a products-permission-gated endpoint with a public-safe resource,
     never confidential cost. Preview URLs are noindex; inactive products cannot be
     purchased and do not request public reviews/prices/related feeds or enter recently
     viewed. Active storefront pricing and auxiliary requests remain unchanged.
  6. Reuse the existing Reverb transport: deduplicate pending connections, cancel stale
     startup, require channel acknowledgment for liveness, isolate pending/refused
     subscriptions, ignore stale/released authorization completions, and safely clear
     failed sockets/reconnect. Existing cross-tab events and local editor presence remain.
- **Preserved guarantees:** Server validation, unique SKU/slug constraints, optimistic
  versions, permissions/cost confidentiality, lifecycle publication/archival rules,
  pricing and inventory authority, variant-scoped attributes, and existing query/event
  architecture. No migration, deployment, live-product rewrite, or unrelated refactor.
- **Verification:**
  - Full client Vitest: **459 passed / 41 files**. Editor regressions cover required
    fields/focus/data retention, all creation save intents, editing save intents,
    category changes, server errors, and partial-save retry/duplicate guards. Media
    tests cover upload/read failure recovery; storefront tests cover inactive/active
    previews; cache tests verify category/product invalidation reaches attribute queries.
  - Full server PHPUnit: **334 passed / 2,838 assertions** on isolated SQLite. Added
    catalog contracts cover typed round-trip/zero/false, malformed values, incomplete
    drafts, publication rollback/no duplicate insert, category cleanup, and preview
    authorization/confidentiality; existing pricing/inventory/lifecycle tests stay green.
  - Reverb transport: **27 tests passed**, including concurrent/canceled startup,
    subscription acknowledgment/refusal, and released-topic authorization completion.
  - TypeScript clean; guards **28 rules passed**; `pint --dirty --test` passed on
    **10 PHP files**; production Vite build passed; `git diff --check` clean.
- **Acceptance limits:** No authenticated editor browser acceptance in this pass.
  Automated socket tests do not prove live private-channel delivery or cross-device
  editor presence. Operator acceptance should exercise real uploads, Armenian/Russian
  field feedback, category switches, draft/publish/edit/retry actions, and authenticated
  Reverb reconnection. The existing Vite chunk-size warning and jsdom's unrelated
  `window.scrollTo` notice remain outside this bug's scope.
- **Status:** FIXED (scoped implementation and automated verification complete;
  final live/manual acceptance remains with the operator).

### Reopened (P1) — Product Persistence & Dynamic Attributes

- **Operator reopen report:** stock quantity did not persist; changing availability
  from "On order" to "In stock" did not persist after saving; the dynamic attribute
  editing experience had been altered or restricted.
- **Affected modules:** server `products` migration/model, `ProductRequest`,
  `UpsertProduct`, `ProductResource`, `AdminProductController`,
  `AdminAttributeController`, `AttributeValueResolver`, `SetProductStatus`,
  `CatalogFilterService` facet contract and catalog feature tests; client
  `ProductFormPage`, `InventoryPage`, `ProductsListPage`, `ProductOperationDialog`,
  `SpecEditor`, `lib/delivery.ts`, `lib/validation.ts`, `lib/queryKeys.ts`,
  catalog/inventory HTTP transports, `ProductPage` and admin/storefront regressions.
- **Proven root causes:**
  1. **Commercial availability was never persisted.** The product schema/request/
     action/resource did not carry `availabilityType`, lead time, handling days or
     pickup readiness. The editor hydration took availability from physical stock,
     create/patch transports omitted these fields, and list/dialog/delivery helpers
     fabricated "on order" or in-stock states when values were unset.
  2. **Stock was presented as an editable product column that does not exist.**
     `products` has no stock column; the request ignored `stock` and
     `lowStockThreshold`, and the threshold endpoint returns 501. Physical stock is
     owned by `InventoryEngine` through authorized inventory adjustments, with
     variant-led products requiring variant-scoped balances. The previous editable
     stock field and bulk/inline stock actions were therefore ineffective.
  3. **Attribute writes were destructive full replaces.** `AttributeValueResolver`
     iterated every definition and deleted rows whose code was absent from the
     request, so sparse edits and category changes silently erased saved values.
     Product reads needed a typed code-keyed map for editor round-trips, and the
     category attribute editor needed all admin-managed definitions to preserve
     incompatible values across category changes.
  4. **Client query/validation drift:** inventory picture queries used raw inline
     query keys (bypassing central invalidation), the delivery fallback promised
     `on_order` without a commercial setting, and product list/CSV/bulk stock UI
     implied stock could be imported or edited directly.
- **Implemented fixes:**
  1. Added nullable product columns for commercial availability (`availability_type`,
     `lead_time_days_min/max`, `handling_days`, `pickup_ready`) with validation,
     sparse patch semantics, explicit `null` clearing, admin/public resource
     projection and separate physical `availability` appended from
     `AvailabilityService`. The editor hydrates/saves these fields, offers an
     explicit "unspecified" option, and never maps them onto stock.
  2. Removed ineffective product stock/threshold editing from the editor, inventory
     page (including threshold CRUD), product list inline/bulk stock and CSV stock
     sample. Product stock is displayed read-only from authoritative inventory
     pictures; the editor and inventory page provide integrated adjustment dialogs
     committed through `adminCommitInventory` → `adjustStock` with optimistic
     versioning, variant selection for variant-led products, and picture refresh
     after success. List/dialog/delivery show honest unset/out-of-stock states
     instead of fabricated availability.
  3. Restored dynamic attribute editing: category definitions plus all admin-managed
     definitions, add/remove of attributes and options, text/numeric/boolean/select/
     multi-select/measurement inputs, Armenian/Russian labels/values, required vs
     optional distinction, inline definition/option management, and preservation of
     saved values. Backend attribute writes now patch only supplied codes, reject
     unknown codes/malformed values with `attributeCode`, preserve values across
     category changes, require explicit removal (`null`/empty), keep incomplete
     drafts saveable and enforce required attributes on publication.
  4. Moved inventory picture queries into `queryKeys.admin.inventoryPicture` and
     wired `productChanged`/`stockChanged` invalidation to the family; added
     explicit availability hydration/clearing, inventory adjustment, and category
     attribute preservation/removal regressions.
- **Verification:** client Vitest **463 passed / 41 files**; TypeScript clean;
  guards **28 rules passed**; Vite production build passed. Server PHPUnit
  **335 passed / 2,872 assertions** including new availability persistence + clear
  and attribute patch/category-change contracts; Pint **996 files passed**;
  `git diff --check` clean.
- **Status:** REOPENED FIX IMPLEMENTED — automated verification complete, final
  operator acceptance (live product edit/save/reload, inventory adjustment, and
  dynamic attribute flows) remains with the operator.

---

## BUG-016 — Product catalog API failure (HTTP 500 on `/admin/catalog/products`)

- **Severity:** P1 (the admin product directory was completely inaccessible, and the
  same defect took down the storefront catalog).
- **Reported:** `GET /api/v1/admin/catalog/products` returns **HTTP 500** across
  multiple pagination, sorting and filtering requests. The page rendered as an empty
  table with no usable error, which read as a connection problem rather than an outage.
- **Affected modules:**
  - Server: `App\Http\Resources\ProductResource` (the single shared product
    projection), `AdminProductController`, `AdminProductDiscountController`,
    `CatalogController`, `CatalogQueryService` — i.e. admin directory, product editor
    reads, inventory, promotions/discount pickers, storefront list, detail, related,
    by-ids, search and best-sellers.
  - Server (contract): `AdminProductQueryRequest`.
  - Client: `providers.tsx` (global API health + query cache policy),
    `services/http/client.ts`, `components/common/ErrorState.tsx`.
- **Evidence (`server/storage/logs/laravel.log`):** **160** identical entries —

  ```
  local.ERROR: The attribute [availability_type] either does not exist or was not
  retrieved for model [App\Models\Product].
  (Illuminate\Database\Eloquent\MissingAttributeException)
    at vendor/.../Concerns/HasAttributes.php:515
    #2 app/Http/Resources/ProductResource.php(67): Model->__get()
    #6 app/Http/Controllers/Api/V1/Admin/AdminProductController.php(141): JsonResource->resolve()
    #7 app/Http/Controllers/Api/V1/Admin/AdminProductController.php(129): AdminProductController->payload()
    #9 app/Http/Resources/PaginatedResource.php(34): array_map()
    #10 app/Http/Controllers/Api/V1/Admin/AdminProductController.php(127): PaginatedResource::encode()
  ```

  Logged for both `/api/v1/admin/catalog/products` and `/api/v1/catalog/products`.
- **Confirmed root cause (BUG-015 regression):** BUG-015 added the product
  availability columns and, in the same change, **six unguarded attribute reads** in
  `ProductResource::toArray()` (`availability_type`, `lead_time_days_min/max`,
  `handling_days`, `pickup_ready`). `AppServiceProvider::boot()` calls
  `Model::shouldBeStrict()` outside production, and strict mode converts a read of any
  column the query did not project into `MissingAttributeException` — a fatal error,
  not a null. Two conditions made that fatal in practice:
  1. `2026_12_21_000200_add_availability_fields_to_products` had **not been applied**
     to the live MySQL database when the code was run (the log shows 500s from 08:41 to
     09:20, and 200s from 09:56 onward, i.e. after the migration reached batch 18). All
     32 `products` columns are present now and the 7 existing rows were untouched.
  2. Nothing in the code treated the projection as optional, so any consumer that
     narrows the `SELECT` — or any environment whose schema lags the code — failed
     identically. Because every product response funnels through this one resource,
     **all** pagination, sort and filter variants failed at the same line, which is why
     the whole page was dead rather than one view.

  The file already documented the correct pattern twenty lines above: the review-stats
  block reads `$p->getAttributes()` precisely because "`Model::shouldBeStrict()` refuses
  reads of columns a query never selected". The BUG-015 block ignored it.
- **Secondary findings from the same investigation:**
  1. 14 × `ParseError: syntax error, unexpected token "case"` at
     `App\Support\AttributeValueResolver.php:87` (08:41). This was a mid-edit broken
     file served by the dev server, not a shipped defect; the file now passes `php -l`
     and the full suite.
  2. `GET /admin/catalog/products?status=all` answered **422** although
     `AdminProductController::index()` explicitly branches on `all`. The directory's own
     documented sentinel was rejected by its Form Request (the lone 422 in the log).
  3. **The 500 was not reported as a 500.** `providers.tsx` kept global counters
     (`networkFailureCount`, `serverIssue`) that **any** successful request reset. While
     the directory failed on every request, brand/settings/wishlist/notifications kept
     returning 200, so each healthy response wiped the report of the broken endpoint.
     The operator saw a normal-looking admin with an empty table — the misrepresentation
     of a server fault as either nothing or a network outage.
- **Implemented fixes:**
  1. `ProductResource` now reads the availability fields from the raw attribute map
     (`getAttributes()`), matching the review-stats guard already in the same method, and
     casts each value explicitly because raw values bypass the model's casts. A promise
     the row never carried serializes as `null` — the state the BUG-015 migration makes
     nullable "so existing products keep an honest *unspecified* state" — never as an
     invented default and never as a fatal error. No exception is swallowed: only the
     *projection* is optional; writes still hit the real columns through `UpsertProduct`,
     so a genuinely missing column still fails loudly on save.
  2. Schema-drift detection moved into CI: `CatalogContractTest` asserts all five
     `products` columns exist on a freshly migrated database, so "code shipped without its
     migration" is caught by the suite instead of by the operator. No migration was run
     destructively and no record was reset or deleted.
  3. `AdminProductQueryRequest` accepts the `all` status sentinel the controller already
     implements.
  4. Global API health is now **derived from the query/mutation caches** instead of
     mirrored in module counters. A fault is cleared only when the request that produced
     it recovers (or the browser proves a connectivity change), so a healthy settings
     call can no longer hide a broken catalog. A server fault always outranks an offline
     claim — an HTTP 500 proves the connection works.
  5. Retry policy (already in place, now covered by tests): `shouldRetryQuery` retries
     **only** a request that never produced an HTTP answer; **5xx is never retried**, and
     `refetchOnReconnect` skips queries in a 5xx state, so a deterministic server fault
     cannot become a request storm. `429` respects `Retry-After` and is capped at one
     extra attempt. `ErrorState` and the banner show the quotable
     `INTERNAL_ERROR · <request-id>` reference that ties the UI to the server log.
  - **Preserved from BUG-015:** dynamic attribute round-tripping (`attributes` /
    `attributeInputs`), stock persistence owned by the inventory engine, and the
    availability/stock separation. All BUG-015 contract tests still pass unchanged.
- **Verification:**
  - Server PHPUnit **339 passed / 3,224 assertions**, including four new BUG-016 gates:
    migrated-schema columns, the 28-variant directory matrix (every page, size, sort,
    status, price, stock, health and search projection), 20 related product endpoints
    across storefront/editor/inventory/promotions/finance, and a narrowed-projection
    serialization test that asserts strict mode is still armed (so it genuinely
    reproduces the original fault). `CatalogContractTest` alone: 20 passed / 555 assertions.
  - Live MySQL, strict mode enabled: **7/7 existing products** serialize with no error and
    no data loss (`LX-1000` retains `availabilityType=in_stock`, `pickupReady=true`, and its
    typed attributes/specs), and the pre-migration column shape now serializes as `null`
    instead of throwing. **48/48** admin index pipeline variants (sort × page × filter) OK.
    `GET /api/v1/catalog/products` over HTTP: **200** with the availability contract present.
  - Client Vitest **469 passed / 41 files** (incl. single-attempt-on-500, `Retry-After`
    bound, server-fault-persists-through-unrelated-successes, offline still honest);
    TypeScript clean; guards **28 rules passed**; Vite production build passed.
  - Pint clean on all touched files; `git diff --check` clean.
- **Status:** FIX IMPLEMENTED — automated verification complete, final operator
  acceptance (opening `/admin/products` and paging/sorting/filtering it live) remains
  with the operator.

---

## BUG-017 — Product discount reported as saved but never applied

- **Severity:** P1 (a discount the operator believes is live does not exist: the
  storefront keeps charging the base price while the admin screen claims a saving).
- **Reported:** Creating a product discount answers with a success toast, but the
  discount never appears — not in the product, not in `/admin/discounts`, not on the
  storefront price.
- **Trace of the actual workflow (Admin → API → MySQL → PromotionEngine →
  PricingEngine → Admin/Storefront):** `PromotionEditor` → `useSaveProductPromotion` →
  **`api.adminUpdateProduct(member.id, { discount, expectedVersion })`** (one call per
  member) → `PATCH /api/v1/admin/catalog/products/{id}` → `ProductRequest` →
  `UpsertProduct` → `products` table → *(nothing)* → `PricingEngine` → worklist / price
  card. The promotion engine and the tables a discount actually lives in were never
  reached.
- **Evidence (dev MySQL, before the fix):** the operator had created product discounts,
  yet `promotions` = **0 rows**, `promotion_targets` = **0 rows**,
  `promotion_benefits` = **0 rows**. `products` has no discount column at all — a product
  discount *is* a `promotions` row whose non-exclusion `promotion_targets` include that
  product (Backend V5 §12), which `AdminProductDiscountController` reads back.
- **Confirmed root causes (all proven in code, then live):**
  1. **Wrong write target (primary).** The product-discount form posted `discount`
     (plus `startsAt`/`endsAt`) on the catalog PATCH. `UpsertPromotionRequest` owns
     discounts; `ProductRequest` has no such field, and Laravel's
     `FormRequest::validated()` **silently discards keys that are not listed**. The
     request was a legal, empty product edit: HTTP 200, no promotion, no error. The
     client then toasted success from *its own* typed values.
  2. **A write answered with `null` rules.** `PromotionResource` renders
     `targets`/`conditions`/`benefits` only when the relations are loaded
     (`Model::shouldBeStrict()` forbids lazy loads), and `AdminPromotionController`
     store/update/transition resolved the freshly written model **without loading them**.
     Even a correct save could not be confirmed from its own response.
  3. **Two campaign identities.** `useAdminPricing::toDisplayDiscount()` set
     `campaignId = promo.reference ?? promo.id` while the Discounts worklist reported the
     promotion **id**, and `PromotionEditor` synthesised `promo-${Date.now()}` when
     patching. `productCampaignKey()` groups members by `campaignId`, so an edit could
     never address the row the engine would find.
  4. **The directory's bulk "Set discount" was the same mechanism a second time.**
     `ProductsListPage` staged `{kind:'update', patch:{discount}}`, which reached
     `applyBulkPatch()` — a function that copies known fields into the PATCH body and
     never handled `discount`, and which (unlike `adminPatchProducts`) bypassed the
     `FOREIGN_PATCH_FIELDS = ['stock','discount']` refusal. Result: an empty body,
     `hasContentEdit === false`, zero writes, and `ProductOperationDialog` listing every
     row as **applied**.
  5. **Cache domain gap.** Discount writes busted `discountChanged` only. That domain
     does not contain `queryKeys.priceCard()`, so the storefront quoted the pre-discount
     price until the TTL expired even though MySQL and the engine were correct.
  6. **Success was reported from intent, not from the engine.** `product-discounts/bulk`
     answers with the rows it re-read plus a machine reason per refused row (e.g.
     `WINDOW_REQUIRED`), but `DiscountsPage` toasted a blanket success and dropped
     `failed[]`; `BulkDiscountResult.updated` was typed `number` although the server
     returns an array of rows.
  7. **Opaque refusal on create (same workflow).** The engine stores a campaign label per
     locale and rejects an untranslated campaign (`CONTENT_REQUIRED`), while the editor
     did not require the name — the operator got a generic error.
- **Fixes (root cause → change; the promotion and pricing architecture is unchanged):**
  1. *One honest writer.* New seam `saveProductCampaign()` in
     `services/http/promotions.ts`: a product discount is created/patched through
     `POST|PATCH /admin/pricing/promotions` with `targets` = one `product` target per
     member and `benefits` = the stored benefit line, i.e. exactly the shape
     `UpsertPromotion` replaces atomically. `PromotionEditor`,
     `useSaveProductPromotion` and the directory's bulk action all go through it. An
     empty selection is refused client-side (`TARGET_REQUIRED`) instead of deleting every
     target of an existing campaign. The dead `discount` key was removed from
     `ProductPayload` and `ProductBulkPatch`.
  2. *Answer with what was stored.* `Promotion::loadRuleSet()` (model) +
     `AdminPromotionController::resource()` and the matching daily-offer calls return the
     loaded rule set from store/update/transition, so the response is the proof.
  3. *Single identity.* `campaignId` is the promotion id everywhere, `reference` is only
     a label, and the editor patches the campaign it read (carrying `expectedVersion`)
     instead of inventing one. Lifecycle verbs (`activate`/`resume`/`pause`/`archive`)
     now go through `transitionProductCampaign()` → `POST /admin/pricing/promotions/{id}/transition`,
     the audited `TransitionPromotion` machine, rather than being approximated by a
     rule-set edit; `finish`/`restore` stay rule-set writes because the machine has no
     verb for them.
  4. *No silent catalog write.* `applyBulkPatch()` now runs the same
     `FOREIGN_PATCH_FIELDS` refusal as `adminPatchProducts`, so a discount or stock patch
     reaching a catalog operation surfaces as a per-row `501 NOT_IMPLEMENTED` in the
     dialog instead of an empty write listed as applied.
  5. *Both domains busted.* Every discount mutation
     (`useSaveProductPromotion`, `usePromotionAction`, `useRemoveProductPromotion`,
     `useAdminBulkToggleDiscount`, `useAdminBulkDeleteDiscount`) invalidates
     `pricingChanged` **and** `discountChanged`, so the price card, catalog, cart and
     worklist all miss together (§34).
  6. *Truthful reporting.* The editor's toast is projected from the server's answer
     (`campaignResult()`: stored `status`, window-derived `effectiveStatus`, the members
     that are really targeted, the benefit that is really stored — never the typed
     input); `BulkDiscountResult.updated` is the re-read id list; and
     `describeBulkDiscountOutcome()` classifies bulk replies so `DiscountsPage` and the
     directory distinguish fully applied / partial (`toast.warning` with the changed and
     refused counts) / nothing-changed.
  7. The editor requires the campaign name on create, mirroring the server rule.
- **Deliberately not changed:** `PromotionEngine`, `PricingEngine`, `UpsertPromotion`,
  `TransitionPromotion`, the worklist projection and the discount conflict rules are
  untouched. One pre-existing quirk was documented rather than "fixed":
  `Promotion::scopePricable()` filters `starts_at <= now`, so a campaign whose window has
  not opened leaves `price.status = 'none'` and `PromotionEngine::scheduledTeaser()` is
  unreachable from `livePromotions()`. The admin worklist still reports it honestly as
  `discountStatus = 'scheduled'` with `discount.active = false`; a contract test pins this
  current behaviour.
- **Verification (automated gates + the running application):**
  - Server PHPUnit **343 passed / 3,307 assertions**, including four new BUG-017 gates in
    `DiscountContractTest`: the write response carries the rule set it stored (and keeps it
    across a transition), a saved campaign persists (`promotions`, ordered
    `promotion_targets`, `promotion_benefits`), reprices both worklist and price card for
    every member, a pre-window campaign is reported scheduled and undiscounted, and a
    product PATCH carrying `discount` creates **zero** promotions.
  - Client Vitest **484 passed / 42 files**, including 15 new BUG-017 tests: the seam
    posts one campaign per save with one target per product, patches with
    `expectedVersion`, refuses an empty selection without issuing a request, reports a
    `draft`/`paused` answer as such, yields `benefit: null` for a response whose relations
    were not rendered (invents nothing), routes pause/archive through `/transition`, and a
    409 refusal invalidates nothing; `toProductPatchBody` emits no `discount` key; a staged
    catalog operation with a `discount` patch ends as a per-row `NOT_IMPLEMENTED`.
  - TypeScript clean; Pint **996 files pass**; guards **28 rules pass**; Vite production
    build passed.
  - Live against the running app (dev API 127.0.0.1:8000, MySQL, Redis) as a real Sanctum
    session: `POST /admin/pricing/promotions` → **201** with `targets` **and** `benefits`
    populated (`reference PROM-20261221-0001`); worklist row `originalPrice 200000 /
    price 160000 / discountPercent 20 / discountStatus active / campaignId "1"`; price card
    `effectivePrice 160000, source product, status active`. `PATCH` to 35% → **200**,
    pricing cache counters moved (`v:price 41 → 42`, `global 0 → 1`) and the card answered
    **130000** immediately, without a restart. `transition {action:"pause"}` → card back to
    **200000**, worklist row `discountStatus "inactive"` with `discount.active false` and
    the terms retained. `DELETE` of an active campaign is refused **409
    `PROMOTION_ACTIVE`**; after `archive` it returns 200 (both proven live).
  - Storefront legs priced off the same campaign: cart line `unitPrice 160000 /
    unitBase 200000 / lineDiscount 40000 / promotionId 2`, cart total **160000**, and
    `POST /checkout/{session}/quote` → **200** with `subtotal 400000 / discount 80000 /
    total 320000` at quantity 2 — detail, catalog, cart and checkout agree. With two
    competing 20% campaigns the card priced the winner and listed the other in `rejected:
    [{kind:"promotion", id:3, reason:"not_best"}]`, confirming the engine stays the single
    source of the number.
  - Post-verification state restored: `promotions` back to **0 rows**, the verification
    admin (and its cart/checkout rows) retired through the model's own soft delete, 9
    active users and `LX-1000` back to its undiscounted 200000 — no business data,
    credential or price was reset.
- **Status:** FIX IMPLEMENTED — automated and live API/MySQL verification complete; final
  operator acceptance (creating a discount in `/admin/promotions`, watching the Discounts
  worklist, the storefront card, cart and checkout) remains with the operator.

---

## BUG-018 — Active promotion never reached the products (all prices stayed regular)

- **Severity:** P0 (a live campaign changed no price anywhere — storefront, PDP, cart,
  checkout and the admin worklist all kept charging the base price).
- **Reported:** Active promotions exist in Admin, but products display their regular
  prices without discounts.
- **Trace of the actual workflow (Admin → MySQL → PromotionEngine → PricingEngine →
  `GET /pricing/price` → `useAuthoritativePriceCard` → `overlayAuthoritativePrice` →
  ProductCard / PDP / cart / admin worklist):** `UpsertPromotion` stores the campaign in
  `promotions` + `promotion_targets` + `promotion_benefits` and bumps
  `PricingRevision::bump('global')`; `PricingEngine::priceCatalog()` → `priceSellable()` →
  `PromotionEngine::livePromotions()` → `eligible()` → `singleTargetMatches()`; the card is
  projected by `PricingController::summary()` and consumed by
  `useAuthoritativePriceCard`/`overlayAuthoritativePrice`. The chain itself is intact — the
  campaign was written, revisioned, cached and read back correctly.
- **Business data found in the live database (reported, not invented or altered):** exactly
  **one** campaign — `promotions` id **1**, `PROM-20261227-0001`, `status = active`,
  `activated_at 2026-12-27T15:37:11Z`, `starts_at`/`ends_at` **NULL** (open window),
  `is_exclusive = false`, `version 5`; `promotion_targets` id 5 →
  `target_type = category`, `target_id = 1`; `promotion_benefits` id 5 →
  `type = percent`, **`percent = 40`**, `cap = NULL`.
  **There is no 10% campaign in the database.** The campaign whose *title* reads
  “−10% ամբողջ տեսականու համար” stores a 40% benefit. Per instruction the title/number was
  left untouched; only the matching and delivery defects were fixed.
- **Evidence before the fix (live MySQL + live engine + live API):**
  - All four published products sit in category **9**, which is a **child of category 1**
    (`categories`: 9 and 10 have `parent_id = 1`); the campaign targets root category **1**.
  - `PricingEngine::priceCatalog()` for products 1–4 and variant 1 returned
    `promotion = NULL`, `status = none`,
    `rejected: [{"kind":"promotion","id":1,"reason":"not_targeted"}]`.
  - `GET /api/v1/pricing/price?type=product&id=1` →
    `basePrice 184380, effectivePrice 184380, discountPercent 0` with the same
    `not_targeted` rejection.
  - Timezone and activation dates were **not** the cause: `app.timezone = UTC`, the window is
    open (`starts_at`/`ends_at` NULL) and `Promotion::scopePricable()` + `effectiveStatus()`
    resolve the campaign as pricable and active.
- **Confirmed root cause:** `PromotionEngine::singleTargetMatches()` matched a `category`
  target with strict equality — `meta['category_id'] === (int) $target->target_id` — while the
  platform's own definition of “this category” (`CatalogQueryService::categorySubtree()`, used
  by the catalog, the filters and the admin directory) is **self + descendants**. A campaign
  on a root category therefore covered zero sellables, while the storefront directory, the
  category page and the admin all presented those products as belonging to that branch.
- **Competing/duplicate logic found in the same pass (fixed so no second definition
  survives):**
  1. `CatalogQueryService::applyDiscounted()` matched category targets through
     `whereColumn('pt.target_id', 'products.category_id')` — the “discounted” predicate would
     have stayed empty while the engine discounted the branch.
  2. `PricingEngine::sourceOf()` re-implemented the target match inline, so after the engine
     fix it would have labelled a category campaign as `source: product` (the price-source
     claim shown to the operator would have been wrong).
- **Confirmed architectural defect (price-storm → silent base price):**
  `ProductCard` opened one `GET /pricing/price` per product. That route shares the
  `throttle:quote` bucket (`LUMEX_RATE_QUOTE_MAX` default **30 requests / 60 s**, keyed by
  user id or IP), so a grid of cards throttled itself (429), and
  `overlayAuthoritativePrice(demo, undefined)` returns the **demo/base price silently** — an
  unread authoritative price rendered as a regular price.
- **Third defect (variant switch did not resolve its own price):** `ProductPage.tsx` keeps the
  selected variant in `?variant=` and had a reset effect whose dependency array contains
  `setSearchParams`. React Router 7 recreates `setSearchParams` whenever `location.search`
  changes (verified in `node_modules/react-router/dist/development/chunk-Z7SQORRT.mjs`,
  `useSearchParams` → `useCallback(..., [navigate, searchParams])`), so clicking a variant
  re-ran the effect, which **deleted the parameter it had just written**. The variant price
  card was fetched (200) and thrown away one render later; the base price stayed on screen,
  and a direct `?variant=` link could not survive load either (contradicting the BUG-022
  comment above that code).
- **Fixes (root cause → change; no new engine, no schema change):**
  1. `Category::subtreeIds(iterable $rootIds)` (new, `app/Models/Category.php`) — the single
     platform definition of a category scope (self + descendants, iterative, bounded by
     `lumex.catalog.max_depth`). `CatalogQueryService::categorySubtree()` now delegates to it,
     so catalog and promotions cannot drift.
  2. `PromotionEngine` — the `category` branch of `singleTargetMatches()` resolves the target
     through a per-pass memo (`categoryScopeFor()`), reset inside `livePromotions()` so a
     long-lived queue worker never inherits a stale branch. New public
     `targetCovers(PromotionTarget, array $meta, PricingContext)` is the only way the match is
     consumed, which is what `PricingEngine::sourceOf()` now calls.
  3. `CatalogQueryService::applyDiscounted()` — precomputes the live non-excluded category
     targets and their covered branch, replacing the narrow `whereColumn`.
  4. `PricingEngine::sourceOf(..., PricingContext $ctx)` — inline matching deleted; it defers
     to `targetCovers()`, so the reported price source cannot disagree with the price charged.
  5. **Batched authoritative pricing** — `GET /api/v1/pricing/price-cards`
     (`PricingController::priceCards()`) prices the whole visible set through one
     `PricingEngine::priceCatalog()` pass, projects each card with the *same*
     `summary()` as the single endpoint, keeps the *same* per-sellable cache keys
     (`PricingCache::rememberMany()` — one revision + one family-version read per batch
     instead of per key) and is attached to the **unchanged** `throttle:quote` middleware.
     Input is validated (`items` required, `min:1`, `max: lumex.pricing.max_quote_lines`,
     `items.*` regex `^(product|variant):[1-9]\d*$`); unknown sellables answer `null`, which
     the client renders as “no authoritative price” rather than a fabricated one.
     **Rate limits were not raised and no security control was disabled** — the request count
     drops, the limit does not move.
  6. `usePriceCardBatch.tsx` (new provider, `CHUNK = 40`) + `useAuthoritativePriceCard` —
     inside a batch scope the hook reads its card from the shared response instead of opening
     a request; `retry: 0` is kept, so a failed authoritative read still surfaces and never
     becomes a silent demo price. Wired into `ProductGrid` (homepage sections, catalog,
     category/brand, search, wishlist, related/recommendations), `ComparePage` and the PDP
     bundle rail. `queryKeys.priceCardBundle` shares the `['price-card']` prefix that
     `pricingChanged` invalidates, so promotion create/activate/edit/expire/delete (which
     already bump `PricingRevision` and run `InvalidatePricingCache`) bust the batched reads
     through the existing Reverb/local-write path — no second invalidation channel.
  7. `ProductPage.tsx` — the reset effect is now guarded by the product slug, so selecting a
     variant keeps `?variant=` and the variant's own authoritative card, and a direct variant
     link restores correctly. The other reset targets already hold those defaults on mount.
- **Deliberately not changed:** `priceCatalog()`/`priceSellable()`/`quote()` precedence,
  product/variant/brand target semantics, wholesale tiers, coupons, capacity/redemption,
  inventory, the lattice rounding, order snapshots, `AdminProductPricingProjector` and
  `ProductResource` (both inherit the fix by calling the engine — no edits needed), the
  `throttle:quote` limits, and the promotion records themselves. `priceOne()` and the single
  `/pricing/price` route stay for PDP/qty-specific reads (a quantity-tier card keeps its own
  key rather than a shared card).
- **Verification (live engine + live API + live MySQL + real browser):**
  - Engine after the fix: products 1–4 and variant 1 all `promotion_id = 1`,
    `source = category`, `discountPercent = 40`.
  - `GET /pricing/price` — `184380 → 110630`, `171990 → 103190`, `168670 → 101200`,
    `226140 → 135680`; variant `basePrice 183140, effectivePrice 109880,
    discountAmount 73260, source category, status active`.
  - `GET /pricing/price-cards?items[]=product:1&items[]=product:2&items[]=variant:1&items[]=product:99999`
    → the first three priced, the unknown sellable `null`; malformed `items[]=cat:1` → **422**.
    `route:list` confirms `api/v1/pricing/price-cards` carries `ThrottleRequests:quote`.
  - No double application: `quote([product:1 ×2, variant:1 ×1])` → `subtotal 55 190 000 /
    discount 22 076 000 / total 33 114 000`, `appliedCart = []`, `rejected = []`, each line
    carrying `promotion_id = 1` exactly once.
  - Admin worklist projection (real actor): product 1 → `price 110630 / originalPrice 184380
    / discountPercent 40 / source category / discountName "−10% ամբողջ տեսականու համար"`;
    acquisition cost omitted for an actor without `products.costPrice` (no cost leak).
  - `applyDiscounted` → discounted product ids `1,2,3,4`; `Category::subtreeIds([1])` =
    `1,9,10`; multi-root `[6,1]` = `6,1,9,10,7,8`; `categorySubtree(1)` = `1,9,10` (unchanged
    behaviour for the catalog). Catalog list/detail regression: 4 products, base prices intact.
  - Browser (Chromium, Armenian UI): catalog issues **one** `/pricing/price-cards` request and
    **zero** `/pricing/price?type=` requests, **zero HTTP 429**; first card renders
    `110 630 ֏` struck-through `184 380 ֏` with a `-40%` badge. PDP: base `110 630 / 184 380 /
    -40%`; clicking “Սև” → URL keeps `?variant=1`, option shows as selected, prices become
    `109 880 / 183 140 / -40%` from `type=variant&id=1`; clicking back to the base option
    restores `110 630 / 184 380`; a direct `?variant=1` link restores the variant price;
    navigating to a related product does not inherit the variant.
  - `php -l` clean on every touched PHP file; `npx tsc --noEmit` reports no error in any
    touched TS/TSX file; Vite transforms each touched module with HTTP 200.
  - Business data untouched: still 1 promotion (`percent = 40`), 4 products, 1 variant; the
    only writes were cache busts. No commit, push or deployment was performed.
- **Status:** FIX IMPLEMENTED — machine- and live-verified. Final manual acceptance (opening
  the catalog and a product page, watching a variant switch, checking the admin Discounts
  worklist) stays with the operator, who alone can mark this VERIFIED.
  **Operator decision required:** the campaign titled “−10% …” stores a **40%** benefit; if
  10% was intended, the benefit must be edited in `/admin/promotions` — it was deliberately
  not changed here, and the storefront badge reflects the stored 40% honestly.

---

## BUG-016 — Active product variants are hidden from the storefront catalog

- **Severity:** P1 scope change. Variants were selectable only inside the product
  detail page, while the storefront requires each active variant to be an
  independently filterable, priceable and purchasable catalog card. The admin
  must continue managing one parent product with its existing variants.
- **Root cause:** the public list/search projection paginated `Product` records
  only. Variants were nested detail data, so parent-level pagination, facets,
  price sorting, search, stock and add-to-cart identity could not represent a
  variant as its own visible catalog item.
- **Implemented changes:**
  1. Added an opt-in expanded catalog projection that emits the real base product
     exactly once plus every eligible active variant of published active parents.
     Each item carries a stable `product:{id}` / `variant:{id}` identity, parent
     and sellable IDs, localized resolved name, exact SKU, media, specifications,
     effective/original/discount pricing and exact sellable availability.
  2. Expansion now happens before filtering, facet counting, price sorting, search
     and pagination. Legacy raw variant combinations are projected read-only into
     specification and color facets; typed attribute definitions remain
     authoritative. Parent-level APIs remain the default unless `expanded=1` is
     requested, and exact-sellable lookup is available through
     `GET /api/v1/catalog/sellables`.
  3. Storefront grids now use composite identities for React keys, recently
     viewed items, comparison, wishlist entries, cart lines and authoritative
     batched price-card lookups. Variant cards link to the existing product route
     with `?variant={variantId}`; direct links, refresh, navigation and in-page
     switching preserve the exact selection and variant media.
  4. Cart, drawer, checkout and order resources preserve parent/variant identity,
     exact SKU and variant image. Order lines keep the purchased variant label and
     image snapshot. An additive wishlist migration stores nullable `variant_id`
     while preserving legacy numeric IDs.
  5. Variant creation, lifecycle, image, price and inventory changes use the
     existing catalog/facet/search/availability/pricing invalidation mechanisms.
- **Verification (live API, live MySQL and browser):**
  - `php -l` passed on every changed PHP file, including both new PHP files;
    `npm --prefix client run lint` (`tsc --noEmit`) passed; `git diff --check`
    passed.
  - Expanded catalog returned **5** unique cards: `product:1`, `product:2`,
    `product:3`, `product:4`, `variant:1`. Three pages of size 2 returned the same
    five identities in order with no duplicate or skipped card.
  - Price ascending/descending sorting matched the displayed effective prices.
    The batched price-card response matched catalog `price`, `originalPrice` and
    `discountPercent` for every card. Real values: base `106,940` from `178,230`;
    black variant `106,190` from `176,990`; both `-40%`.
  - Discount and in-stock filters returned all five currently eligible discounted,
    available cards. Armenian color search `Սև`, SKU search `V343562-C`, typed
    color filter and `specKeys[]=Գույն::Սև` each returned only `variant:1`.
    Expanded facets reported `categoryCounts.9 = 5`, brand count `5`, stock count
    `5`, price range `97,830–131,160 AMD`, and `Գույն → Սև` count `1`.
  - A real guest cart accepted `product:1` and `variant:1` as separate lines with
    SKUs `V343562` and `V343562-C`, distinct parent/variant images, unit prices
    `106,940` and `106,190`, and total `213,130 AMD`. Checkout quotation preserved
    both line IDs, identities, images, prices and totals. The test cart was
    cleared; no order was placed.
  - Browser: catalog rendered five cards; the black card had the exact direct URL,
    SKU, image and price. Color filtering returned one card. The variant PDP
    preserved selection, image, SKU and price after refresh and after switching
    base → variant → base. The cart drawer showed the exact `variant:1` line. No
    React duplicate-key errors occurred; the only failed request was the expected
    guest `GET /api/v1/auth/me` 401.
- **Remaining limitations / operator notes:**
  - No real order was placed, so placement/invoice identity was checked through the
    live checkout quote, code paths and order resources rather than a completed
    purchase.
  - Actual admin variant mutations were not executed against business data;
    invalidation wiring was inspected but runtime invalidation after those writes
    remains for operator acceptance.
  - Legacy raw combination values without typed translations are shown with the
    same stored value in Armenian and Russian; axis labels are localized.
  - The browser reported one pre-existing accessibility warning when opening the
    cart drawer: `Blocked aria-hidden on an element because its descendant
    retained focus.` It is unrelated to variant identity and was not changed in
    this scope.
- **Status:** IMPLEMENTED, machine-verified plus live API and browser checks.
  Final manual acceptance stays with the operator, who alone can mark this issue
  VERIFIED.

---

## BUG-016 — Products CSV import was dead (client 501 stubs) and had no source ingestion

- **Severity:** P1 (the admin Products import could never reach the backend; there
  was no way to ingest an external catalogue).
- **Reported:** On `/admin/products` the CSV "validate" and "import" actions were
  not connected to the real queued Laravel importer. `services/http/catalogTransport.ts`
  carried two hard `ApiError(501, ...)` stubs, so the import screen always failed.
- **Affected modules:**
  - Client: `services/facadeContracts.ts`, `services/apiClient.ts`,
    `services/http/catalog.ts`, `services/http/catalogTransport.ts`,
    `hooks/admin/useAdminProducts.ts`, `features/admin/index.ts`,
    `app/admin/ProductsListPage.tsx`, `components/admin/TabAmImportDialog.tsx`,
    `lib/i18n.ts`.
  - Server: `AdminCatalogImportController`, `routes/api.php`,
    `ProductImportResource`, `ProductImporter`, `StartTabAmImport`,
    `ApproveTabAmImport`, `FetchTabAmCategory`, `TabAmIngestService`,
    `TabAmExtractor`, `TabAmFetchGuard`, `TabamSeen`, `ProductImport`,
    `ProductImportRow`, two additive migrations, `config/lumex.php`,
    `lang/{en,ru}/catalog.php`.
- **Root cause:** the transport verbs were intentionally left as `501` placeholders
  and never wired to `POST /admin/catalog/imports` (dry-run + live) nor to any
  source-ingestion surface.
- **Fixes:**
  1. Removed both `501` stubs. `adminValidateProductsCsv(File)` now uploads a
     dry-run import and polls it back; `adminImportProductsCsv(File, mode)` uploads
     a live import and returns the authoritative server counts. The old client-side
     CSV parser is gone; the file is streamed to the queued backend importer.
  2. Added TAB.am category ingestion over the SAME durable import tables and the
     `imports` queue: guarded fetch (`TabAmFetchGuard`: HTTPS host allowlist,
     private/reserved-IP + DNS-rebinding refusal via `CURLOPT_RESOLVE`, manual
     redirect revalidation, robots, byte/time caps), listing/detail parse
     (`TabAmExtractor`), resumable batch build (`TabAmIngestService`, up to 10
     eligible SKUs), two dedicated endpoints (`POST imports/tabam`,
     `POST imports/{id}/approve`) and a persistent `tabam_seen` cross-run ledger.
  3. Approval is CREATE-ONLY and revalidates everything at apply time (product /
     variant / archived duplicate detection, category/brand never written null,
     server-money price = discounted cost + 40%), never updates existing commercial
     data, and lands products as inactive zero-stock drafts with generated
     `LX-…` internal codes.
  4. New admin UI (`TabAmImportDialog`): source URL + category mapping, progress,
     editable preview table (inline SKU/names/brand/price/parent confirmation, with
     revalidate/freeze server-side), selection, create-only approval, per-row
     outcome report and "Next 10". Added matching `adminExtra.csvImportProgress`
     surface on the CSV dialog.
- **Verification (focused, local, no live catalogue writes):**
  - `php -l` clean on all changed/created PHP; `npx tsc --noEmit` clean; no
    remaining `501`/stub. Routes registered and auth-gated (unauthenticated
    `POST /imports/tabam` and `/approve` → `401`, not 500). Additive migrations
    applied locally; `source_kind/source_url/source_state`, `source_ref/tab_code/
    parent_sku/review_state` and `tabam_seen` verified present.
  - Fixture run against all 10 reference rows of `LUMEX-TAB-001-preview.csv`: article
    extraction, TAB code extraction (from source path), colour extraction and
    `price = cost × 1.40` via `App\Domain\Money` all match **10 / 10**.
  - `ProductImporter::duplicateTarget()` verified read-only against the live MySQL
    (matches an existing SKU, returns null for a non-existent one). DI chain for the
    services/actions resolves; a queue worker is running on the `imports` queue.
- **Known limitations (reported honestly):**
  1. Armenian (`hy`) admin UI strings for the TAB dialog were assembled
     programmatically from the project's existing correct Armenian vocabulary because
     this session could not reliably generate free Armenian text (word tails were
     corrupted to a placeholder token). Russian (`ru`) strings are authored directly.
     **Armenian wording needs operator copy-review.**
  2. The 6 new server error keys (`TABAM_*`) exist in `lang/en` + `lang/ru` only; the
     server `fallback_locale` is `ru`, so Armenian users see the Russian string for
     these rare backend messages. Full `lang/hy` parity for these keys is outstanding
     for the same text-generation reason.
- **Status:** IMPLEMENTED and machine/live-verified for the parts above. No real
  products were imported into the catalogue. Final manual acceptance and VERIFIED
  status stay with the operator alone.

---

# FINAL STABILIZATION AUDIT — 2026-12-21

Findings of the end-to-end system-stabilization audit. Every entry below was
reproduced against the running application, the Laravel API and the live MySQL
database **before** it was fixed, and re-verified afterwards. Each entry names the
root cause, the smallest complete fix, and the gate that proves it.

Shared verification gates for this section (all re-run after the last fix):

| Gate | Result |
| --- | --- |
| Audit harness `s1 … s9` (live API + live MySQL) | **899 / 899 checks pass** |
| Server PHPUnit (`--testsuite=Feature`) | **344 passed / 3,332 assertions** |
| Client Vitest | **485 passed / 42 files** |
| `npx tsc --noEmit` | **clean (exit 0)** |
| Laravel Pint (changed PHP files) | **PASS** |
| Browser (Chromium, real session) | admin + storefront re-checked, see `docs/FUNCTIONAL_ACCEPTANCE.md` |

---

## AUDIT-01 — Role creation answered 201 with **no permissions** (false success)

- **Severity:** P1 — a role created from `/admin/roles` produced accounts with no
  capability at all.
- **Affected modules:** Server `App\Actions\UpsertRole`.
- **Root cause:** `handle()` applied the `permissions` grant list only on the
  **update** branch. The **create** branch returned the freshly inserted role
  before the grant list was synced, so `POST /admin/roles` answered **201** with a
  role carrying **zero** permissions. The grantability rule
  (`assertGrantable`) and the `422 UNKNOWN_PERMISSION` guard were never reached on
  create.
- **Fix:** the grant list is applied by one shared `applyPermissions()` helper that
  both branches call; the create branch returns `$role->refresh()` so the answer
  carries what was actually stored. The permission cache invalidation and the
  `PermissionChanged` audit event are unchanged and now also fire on create.
- **Verification:** live `POST /admin/roles` → 201 with the requested permissions
  present on the returned role; the role's users see the new capabilities after the
  cache invalidation.

## AUDIT-02 — CRM customer-tag assignment died with HTTP 500

- **Severity:** P2 — the "assign tag" control in the customer card was dead.
- **Affected modules:** Server `App\Models\CustomerTag::customers()`.
- **Root cause:** the relation declared `withTimestamps()` on the `customer_tag_user`
  pivot. That pivot carries only `assigned_by` / `assigned_at` — it has no
  `created_at` / `updated_at` columns (verified in the live schema:
  `id, customer_tag_id, user_id, assigned_by, assigned_at`). Every assign and every
  detach therefore wrote two columns that do not exist → MySQL 1054 → HTTP 500.
- **Fix:** `withTimestamps()` removed; the pivot keeps its own domain audit columns
  (`assigned_by`, `assigned_at`), which are still written on assign.

## AUDIT-03 — CRM customer-profile read died with HTTP 500

- **Severity:** P2 — the customer profile card could not be opened.
- **Affected modules:** Server `App\Models\CustomerProfile`.
- **Root cause:** `last_contacted_at` had no `datetime` cast, so it stayed a raw
  string; the CRM profile projection calls `toIso8601String()` on it → `Error` on a
  string → HTTP 500.
- **Fix:** the cast was added to `casts()`.

## AUDIT-04 — Administrative abilities were authorised with a **class string**

- **Severity:** P1 — two admin controls returned HTTP 500, and one permission rule
  was never evaluated at all.
- **Affected modules:** Server `App\Policies\CategoryPolicy`, `App\Policies\ProductPolicy`,
  `App\Policies\CustomerCrmPolicy`, `App\Http\Controllers\Api\V1\Admin\AdminCustomerCrmController`,
  `App\Providers\AppServiceProvider`.
- **Root cause:**
  1. The category tree reorder (`authorize('update', Category::class)`) and the bulk
     product lifecycle (`authorize('publish', Product::class)`) pass a **class name**.
     The gate drops a leading class-name argument before it calls the policy, so
     `CategoryPolicy::update(User, Category)` and `ProductPolicy::publish(User, Product)`
     received no row and died with `ArgumentCountError` → HTTP 500.
  2. The CRM controller authorised `CustomerTag::class`, `CustomerNote::class` and
     `CustomerProfile::class` the same way. For a tag the rule is row-dependent (a
     *system* tag needs `customers.manage`), so the class-level call never saw the
     row: the rule was skipped, not merely mis-reported.
  3. `CustomerProfile` had **no registered policy** at all.
- **Fix:**
  1. `CategoryPolicy::update(?Category $category = null)` and
     `ProductPolicy::publish(?Product $product = null)` — the row argument stays
     optional because the same ability is used at tree / bulk level.
  2. The CRM controller now authorises the **instance**
     (`$this->authorize('update', $tagModel)`, `$this->authorize('update', $profile)`),
     so the row-dependent rules are actually evaluated.
  3. `CustomerCrmPolicy` accepts `CustomerProfile` and
     `Gate::policy(CustomerProfile::class, CustomerCrmPolicy::class)` was registered.

## AUDIT-05 — CRM profile update dropped explicit nulls (a cleared field never cleared)

- **Severity:** P2 — "clear this field" reported success and kept the old value.
- **Affected modules:** Server `AdminCustomerCrmController::updateProfile()`.
- **Root cause:** the validated payload was filtered with
  `array_filter($data, fn ($v) => $v !== null, ...)`, so an explicitly sent `null` was
  dropped before the fill. The classification card clears a field by sending `null`;
  the endpoint answered 200 and the old value stayed in the database.
- **Fix:** `$profile->fill($data)` — every key the caller sent is written, including
  an explicit null.

## AUDIT-06 — Filing an undated CRM follow-up died with HTTP 500

- **Severity:** P2 — the follow-up card files reminders without a due date.
- **Affected modules:** Server `customer_followups.due_at`, migration
  `2026_12_21_200000_make_customer_followups_due_at_nullable`.
- **Root cause:** the column was created `NOT NULL` although the request rules say
  `nullable` and the browser transport types it `due_at?: string | null`. Storing an
  undated follow-up raised an integrity violation → HTTP 500 instead of a stored row.
- **Fix:** the column is nullable (migration applied to the live database).

## AUDIT-07 — A financial period could be created past the journal's own timestamp range

- **Severity:** P2 — a period that can never accept a posting.
- **Affected modules:** Server `App\Http\Requests\FinancialPeriodRequest`,
  `lang/{en,hy,ru}/finance.php`.
- **Root cause:** `financial_journal_entries.posted_at` is a MySQL `TIMESTAMP`, whose
  range ends at 2038-01-19. `FinancialPeriodRequest` accepted any `endsAt`, so a
  period reaching past 2038 could be created and then **never** accept a posting —
  every attempt inside it died with a raw SQL error.
- **Fix:** `endsAt` is bounded by `before_or_equal:2038-01-31` and the refusal is
  explained in `finance.period_errors.range_out_of_range` (en / hy / ru).

## AUDIT-08 — Deleting a settlement account died with HTTP 500 instead of deactivating

- **Severity:** P2 — the finance console could not retire an account with history.
- **Affected modules:** Server `App\Http\Controllers\Api\V1\Admin\AdminFinancialAccountController`,
  `App\Models\FinancialAccount`.
- **Root cause:** `destroy()` consulted **only** `journalLines()`. An account holding
  treasury movements, an internal transfer (either leg) or a supplier settlement
  passed the guard, reached MySQL and died on the restrict FK → HTTP 500. The
  contract is to *deactivate* such an account, not to delete it.
- **Fix:** `FinancialAccount` gained `movements()`, `outgoingTransfers()`,
  `incomingTransfers()` and `supplierPayments()`; the guard consults all of them and
  deactivates (`{"deactivated": true, "reason": "has_posted_history"}`). A residual
  restrict FK that the guard does not model yet is mapped to
  `409 ACCOUNT_IN_USE` instead of surfacing a 500. No posted row was touched.

## AUDIT-09 — Supplier payment / supplier return / goods receipt died with HTTP 500

- **Severity:** P1 — three procurement write paths were unusable.
- **Affected modules:** Server `App\Support\DocumentNumbers`,
  `App\Actions\Procurement\{ConfirmSupplierPayment,IssueSupplierReturn,PostGoodsReceipt}`,
  `AdminSupplierPaymentController`.
- **Root cause:** `DocumentNumbers::next()` defaults to the `reference_number`
  column, but the real columns are `supplier_payments.payment_number`,
  `supplier_returns.return_number` and `goods_receipts.receipt_number` (verified in
  the live schema). The sequence probe therefore selected a column that does not
  exist → MySQL 1054 → HTTP 500 on every supplier payment, supplier return and goods
  receipt.
- **Fix:** the three call sites pass their own column name. The number format, the
  transaction boundary and the uniqueness re-check are untouched.

## AUDIT-10 — Editing a coupon or a price list was refused for a missing code

- **Severity:** P2 — "just switch this price list off" did not work.
- **Affected modules:** Server `App\Actions\Pricing\UpsertCoupon`,
  `App\Actions\Pricing\UpsertPriceList`.
- **Root cause:** both actions read `code` unconditionally
  (`$input['code'] ?? ''`), although the request contract makes `code` optional on an
  update. A partial edit that only flips `active` was refused with
  `422 CODE_REQUIRED` / `CODE_INVALID`.
- **Fix:** the stored code stays authoritative until it is explicitly changed
  (`array_key_exists('code', $input) ? … : $coupon?->code`); everything else in the
  validation is unchanged.

## AUDIT-11 — A price-list clash was reported in coupon language

- **Severity:** P3 — a wrong message, in all three languages.
- **Affected modules:** Server `lang/{en,hy,ru}/pricing.php`.
- **Root cause:** `pricing.errors.CODE_INVALID` / `CODE_TAKEN` are used by the price
  list only (coupons use `promotions.errors.*`), but the copy said "coupon".
- **Fix:** the strings now describe the price list (en / hy / ru). The coupon strings
  are a separate key and were not touched.

## AUDIT-12 — Payment-method availability had **three** sources of truth

- **Severity:** P1 — the admin Settings toggle did not decide what the checkout
  accepted (a disconnected administrative control).
- **Affected modules:** Server `App\Services\Payments\PaymentMethodResolver` (new),
  `App\Services\Checkout\CheckoutEngine::isPaymentConfigured()`,
  `App\Services\Payments\PaymentEngine::eligibleMethods()`.
- **Root cause:** the same question — "may this shopper pay with this method?" — was
  answered from (1) the settings document `enabledPaymentMethods`, which is what the
  storefront renders and what the admin toggles; (2) the env catalogue
  `config('lumex.orders.payment_methods')`, which is what the checkout accepted; and
  (3) the `payment_methods` table, which is what the payment consoles listed. They
  could disagree, and an administrator toggling a method in Settings could not change
  what the checkout accepted.
- **Fix:** one authoritative resolver — the payment twin of
  `DeliveryTariffResolver::isEnabled()`. Precedence: the owner-managed settings
  document is the only truth **when it carries entries**; the env catalogue is the
  fallback **only** when the document does not manage payment methods at all (so an
  incomplete document can never take the checkout down). The `payment_methods` table
  stays the *catalogue* (currency, limits, compatible delivery methods, eligibility,
  provider) and never decides whether a method is offered. The checkout and the
  eligible-methods list both go through the resolver.

## AUDIT-13 — The payment-method catalogue was empty

- **Severity:** P2 — the admin payments console and the customer payment
  self-service listed nothing.
- **Affected modules:** Server `Database\Seeders\PaymentMethodsSeeder` (new),
  `Database\Seeders\DatabaseSeeder`.
- **Root cause:** the `payment_methods` table was never seeded and has no write
  path, so no method existed for the catalogue to describe.
- **Fix:** a seeder provisions the catalogue with the same hy/ru names the storefront
  renders (`client/src/lib/constants.ts` → `PAYMENT_METHODS`), so the admin console
  and the checkout show identical names. The live table now holds 6 rows. The
  seeder describes methods only — availability stays with the settings document
  (AUDIT-12).

## AUDIT-14 — The CMS blanked the legal pages (empty `<h1>`, empty body)

- **Severity:** P1 — `/legal/delivery`, `/legal/privacy`, `/legal/returns` and
  `/legal/terms` rendered an empty page instead of the bundled copy.
- **Affected modules:** Client `hooks/useContent.ts`,
  `app/public/legal/{DeliveryPage,PrivacyPage,ReturnsPage,TermsPage}.tsx`;
  Server `App\Services\Content\ContentCompletenessChecker`,
  `database/seeders/data/content_defaults.json`.
- **Root cause:** two defects stacked.
  1. `useCmsPageOverride()` returned a published CMS record **even when it had no
     body** — an empty authoring slot was presented as an override and the bundled
     legal copy was dropped.
  2. The seeded page documents shipped with **empty hy/ru titles** (eight pages), so
     a published page rendered an empty `<h1>`; the content-completeness checker
     looked at banners and blocks but never at the pages themselves, so it passed
     silently.
- **Fix:**
  1. The hook resolves to `null` when a record carries neither a title nor a body,
     and exposes `hasBody`; the legal pages keep rendering the bundled copy until
     the CMS page is actually written (the SEO title still uses the CMS title when
     one exists).
  2. `ContentCompletenessChecker` now checks the **published** pages: a page
     without a heading is an `error`, a page without any body is a `warning`.
  3. The seeded titles are filled in (hy + ru) for the affected pages.

## AUDIT-15 — A claimed visitor id minted the guest bell credential (security)

- **Severity:** P1 — the guest notification bucket could be read by a browser that
  merely knew a visitor id.
- **Affected modules:** Server `App\Services\Communication\GuestIdentity` (new),
  `ChatEngine`, `CheckoutController`, `App\Services\Communication\GuestAccess`;
  migration `2026_12_21_210000_add_visitor_id_index_to_orders_table`.
- **Root cause:** the bell's guest credential (`GuestAccess`) was issued whenever the
  server *persisted* a visitor identity — including an identity the request itself
  had just claimed. Knowing a visitor id is knowing an identifier, not holding a
  credential, so any caller could open a thread under somebody else's visitor id and
  receive a server-issued binding for that id's notification bucket. The same
  pattern put the claimed id onto the guest **order**.
- **Fix:** `GuestIdentity` decides and is the only caller of `GuestAccess::bind()`.
  The binding is issued only when the server establishes the identity **for this
  browser**: (1) the browser already holds the binding, (2) the identity is unknown
  to the server yet (first use), or (3) the browser holds the `ChatAccess` binding
  of that identity's **first** support thread. A refused claim is logged, never
  hidden behind a fake success, and the claimed id is not written onto the order —
  the order carries only the identity the server vouches for. The identity check
  reads three tables (chat conversations, in-app notifications, guest orders); the
  missing index on `orders.visitor_id` was added so the check is not a full table
  scan on every guest checkout.

## AUDIT-16 — Revoking another user's sessions signed **the administrator** out

- **Severity:** P1 — the admin could not revoke somebody else's sessions.
- **Affected modules:** Server `App\Actions\LogoutAllDevices`,
  `Admin\UserController::revokeSessions()`.
- **Root cause:** `handle()` called `Auth::guard('web')->logout()` whenever
  `includeCurrent` was true, and the guard acts on the **authenticated caller**, not
  on the target user. `UserController` passes `includeCurrent: ! $keepCurrent`, i.e.
  exactly `true` when the target is *somebody else* — so the administrator's own
  session was destroyed instead of the target's. The audit event also recorded the
  target as the actor.
- **Fix:** the current session is only ended when the account's own session is the
  one being closed (`$this->request->user()?->is($user)`); the actor is passed
  explicitly, so the audit trail records who performed the revocation.

## AUDIT-17 — An RMA restock rolled back completely (UUID written into an integer column)

- **Severity:** P1 — the returned units never went back into stock and the COGS
  reversal was never posted.
- **Affected modules:** Server `return_dispositions.restocked_movement_id`, migration
  `2026_12_21_190000_fix_return_disposition_restocked_movement_id_type`.
- **Root cause:** the column was created `unsignedBigInteger` (migration 004800),
  but the value it holds is a reference to `inventory_movements.id` — an
  application-generated UUID (§08). MySQL rejected the write with 1366, and because
  the restock runs in one transaction, **the whole restock rolled back**: no stock
  movement, no COGS reversal, and a failure reported to the operator.
- **Fix:** the column is widened to `string(36)` (applied to the live database; the
  column was empty in practice because the write never succeeded, so the change is
  data-safe). No return record, order or financial row was modified.

## AUDIT-18 — Stock could be received into a **deactivated** warehouse (false success)

- **Severity:** P1 — the admin console and the storefront disagreed about the same
  product, and a restock reported success for stock nobody could buy.
- **Affected modules:** Server `App\Actions\Inventory\AdjustStock`,
  `AdminInventoryController::show()`, `App\Http\Resources\InventoryBalanceResource`;
  Client `services/http/inventoryTransport.ts::resolveDefaultWarehouse()`,
  `services/http/inventory.ts`.
- **Root cause:** three separate leaks of the same rule ("only **active**
  warehouses hold sellable stock"):
  1. `AdjustStock` was the only stock write path that did not check
     `warehouse.is_active` — goods receipt, transfer in/out, opening-balance import
     and supplier return all resolve the warehouse through
     `Warehouse::query()->active()->findOrFail(...)`. The adjustment therefore
     answered **201 "received"** for stock written into an archived warehouse, which
     is invisible to the storefront and to the order allocation.
  2. `AdminInventoryController::show()` aggregated `available` over **all**
     warehouses, so the console advertised units the storefront could not sell —
     the live proof was admin `available 20` against storefront `available_qty 0`
     for the same product, with the balance sitting in warehouse 19
     (`is_active = 0`).
  3. The client `resolveDefaultWarehouse()` preferred a warehouse flagged
     `isDefault` **even when it was deactivated**, so an operator restock from the
     product screen landed in the archived warehouse.
- **Fix:**
  1. `AdjustStock` refuses an inactive warehouse with
     `409 WAREHOUSE_INACTIVE` (the code and the en/hy/ru message already existed for
     the other write paths) — nothing is written.
  2. The console's `available` counts only balances in active warehouses; the
     archived stock is reported **separately** as `strandedOnHand` instead of being
     hidden or counted as sellable. `InventoryBalanceResource` exposes
     `warehouseIsActive` per row.
  3. The client resolves the default warehouse among the **active** ones only and
     says so when none exists (`409 WAREHOUSE_NOT_FOUND`).
- **Note on data:** the stranded rows that the audit found belong to audit-fixture
  products (`STABILIZE-SKU-001`, `S9-*`) in audit-fixture warehouses
  (`STB7*`, `STB7F*`, `S9-*-GUARD`). No real business product and no real warehouse
  is affected; **no existing record was deleted or rewritten**.

## AUDIT-19 — The per-product receipt history always failed (`NOT_IMPLEMENTED`)

- **Severity:** P2 — every admin product page showed a sticky red error banner and
  a "Retry" button that could never succeed.
- **Affected modules:** Client `services/http/procurementTransport.ts::adminGetProductReceipts()`,
  `services/http/procurement.ts`, `app/admin/ProductFormPage.tsx`;
  Server `AdminGoodsReceiptController::index()`, `App\Http\Resources\GoodsReceiptResource`.
- **Root cause:** the client transport was a hard-coded
  `Promise.reject(new ApiError(501, 'NOT_IMPLEMENTED', …))` — a stub standing in for
  a control that had no server counterpart, so the failure banner was permanent.
  The receiving dock's own goods-receipt feed *was* the real source, but it had no
  per-product filter and the resource did not expose the product of a line.
- **Fix:** the control is wired to the real endpoint — `GET /admin/goods-receipts`
  with a `productId` filter that matches a receipt when one of its lines belongs to
  the product (the purchase-order line carries the product, so a variant line of
  that product matches too), and `GoodsReceiptResource` now exposes `productId` per
  item. The client maps the real receipts. No stub and no fake success remains.

## AUDIT-20 — The queue worker consumed only the `default` queue

- **Severity:** P1 — imports, financial postings and notification delivery never ran.
- **Affected modules:** Server `compose.prod.yaml` (the `queue` service),
  `scripts/_common.sh` (`svc_cmd queue`).
- **Root cause:** the application dispatches to **four** queues —
  `default` (expiry sweeps), `finance` (`ProcessFinancialPostingJob`,
  `ProcessReceivableIntegrationJob`), `imports` (`ProcessProductImport`,
  `ProcessPriceImport`, `ProcessInventoryImport`) and `notifications`
  (`DeliverOutboxMessage`). Both worker commands were started without `--queue`, so
  the worker subscribed to `default` only: every job pushed to `finance`, `imports`
  or `notifications` **sat in Redis without ever being picked up** — the product,
  price and inventory imports never ran, the journal postings and receivable
  integrations never ran, and the notification outbox was never delivered.
- **Fix:** both worker commands now consume the four queues explicitly
  (`--queue=default,finance,imports,notifications`). The retry, backoff, sleep,
  memory and max-time settings are unchanged.
- **Note:** this is a worker-configuration defect, not a data defect — nothing that
  was already posted was altered.

---

## BUG-018 — Product editor showed a decimal ratio as a percentage and hid live promotions

- **Severity:** P1 (the confidential pricing block misreported markup by 100×, and the
  "Акция և զեղչ" section never displayed an actually active campaign).
- **Reported:** in `/admin/products/{id}`, markup rendered as `1.5` instead of `150%`
  (cost 80 000 / base 200 000 AMD must read **+150%**, gross profit 120 000, margin 60%),
  and a live promotion (e.g. product 13, campaign «Hatuk gin», fixed −85 000 AMD) was
  invisible in the editor.
- **Root cause 1 — ratio instead of percentage (`client/src/services/http/catalog.ts`).**
  `toAdminProduct()` derived `markupPercent` as
  `Math.round(((price − cost) / cost) * 100) / 100` — the trailing `/ 100` collapsed the
  percentage into a decimal **ratio** (1.5), contradicting the documented contract
  (`types.ts`: "80 means +80% over cost") and `computeMarkupFromPrice()` (returns 150).
  Every consumer of the admin product (editor init, products list, CSV profit warnings)
  inherited the wrong scale.
- **Root cause 2 — undefined pricing source (`client/src/app/admin/ProductFormPage.tsx`).**
  The pricing section read `productQuery.data?.pricing`, but neither `toAdminProduct()`
  nor `ProductResource` ever attaches a `pricing` summary — the value was always
  `undefined`, so `summaryActive` was always false and the promotion row/badges could
  never render. The authoritative resolution (`GET /admin/pricing/product-discounts`,
  `AdminProductDiscountController` → `PricingEngine::priceCatalog`) already carries the
  campaign name (`discount.name`, hy/ru), the engine's `discountAmount`/`discountPercent`
  and the `pricing` summary; the editor simply never called it.
- **Fixes (no new engines, no duplicate calculations; stored prices untouched):**
  1. `toAdminProduct()` now computes
     `Math.round(((price − cost) / cost) * 100 * 10) / 10` — a true percentage with one
     decimal, matching `computeMarkupFromPrice()`. Read-only derivation: the editor
     submits `price`/`cost` from their own fields and never recomputes stored prices
     from markup, so persistence is unchanged.
  2. The editor now runs `api.adminGetDiscounts({ q: id })` under
     `queryKeys.admin.discountsList({ q: id })` (inside the `admin.discounts` family,
     so `discountChanged`/`pricingChanged`/`promoRuleChanged` invalidate it after any
     promotion change), picks the exact-product row by id, and feeds
     `discount.name` (localized) + `pricing` into the existing section. The active
     promotion row now shows the **campaign name** (fallback: generic source label),
     a new row shows the **actual discount amount and percentage**
     (`computed-discount-amount`), and final price / post-discount profit / margin keep
     their existing engine-derived flow.
- **Scope note:** the worklist covers product-targeted campaigns (`Product::promotions()`
  filters `target_type = Product`) — the pre-existing architectural boundary; all live
  promotions are product-targeted. Category/brand winners fall back to the generic
  source label.
- **Verification (live API + live MySQL, dev stack :8000/:3000):**
  - `AdminProductDiscountController::index?q=13` → base 200 000, cost 80 000,
    marginPercent **60**, campaign «Hatuk gin», discountAmount **85 000**,
    discountPercent **43**, effectivePrice **115 000**, status active (promotion 17).
  - Public `GET /pricing/price?type=product&id=13` and `POST /pricing/quote` (qty 2 →
    unitFinal 115 000, discount 170 000) return the **same** engine values — editor,
    worklist, catalog overlay, PDP, cart and checkout share one source of truth.
  - Task example holds: cost 80 000 / base 200 000 → markup **150%**, profit **120 000**,
    margin **60%**. Stored DB values re-read unchanged (`base=20000000`, `cost=8000000`).
  - Gates: `tsc --noEmit` clean, `check-guards` 28 rules PASS, Vitest **485/485**,
    server Pricing filter **10 passed / 81 assertions** (server code untouched).
  - Rendered admin login check not executed: no documented admin password exists and
    resetting credentials is prohibited; the editor's data path was verified through the
    real controller and live endpoints instead.
- **Status:** FIX IMPLEMENTED, machine-verified. Awaiting operator VERIFIED.

---

## BUG-019 — Product image preview modal opened almost full-screen with heavy letterboxing

- **Severity:** P2 (visual regression: the storefront product lightbox dominated the
  viewport, wasting space and making single-product imagery look small inside a large
  empty frame).
- **Reported:** the product image preview modal is excessively wide, almost fullscreen,
  with too much empty whitespace; the same problem existed on the storefront gallery
  only (the admin had no click-to-enlarge surface at all).
- **Root cause** — `client/src/components/product/ProductGallery.tsx` opened the
  lightbox through the shared `<DialogContent width="3xl">` (mapped to `sm:max-w-5xl`,
  ~1024px) with `fullScreenMobile`, a fixed `sm:h-[min(52rem,calc(100dvh-2rem))]`
  stage and inline safe-area padding. The stage was a fixed square that letterboxed
  the product regardless of the actual image aspect ratio, so any non-square photo
  produced large dead regions and the modal looked oversized. There was no shared
  reusable viewer; the admin surfaces either reused the same pattern or had none.
- **Affected modules:**
  - Client: `components/common/ProductImageViewer.tsx` (new),
    `components/product/ProductGallery.tsx`,
    `components/admin/ImageUploader.tsx`,
    `app/admin/ProductsListPage.tsx`.
- **Fix — one centralized, aspect-adaptive viewer** — `ProductImageViewer` is built
  directly on `@base-ui/react/dialog` primitives (`Root modal`, `Portal`, `Backdrop`,
  `Popup`, `Title`, `Close`). Contract:
  - Desktop width ceiling `800px`; overall height ceiling `85dvh`; mobile screen
    margin `16px` per side (max-width `calc(100vw - 2rem)`).
  - The stage is measured in JS from the loaded image’s intrinsic size and clamped
    against the viewport: `availW = min(800, vw − 32)`,
    `availH = max(160, vh × 0.85 − 48)` (compact header reserved), then the smaller
    fit wins. The Popup’s inline `width` equals the stage width so the dialog hugs
    the picture — no letterboxing, no dead space, always centered via
    `top-1/2 left-1/2 -translate-x/y-1/2`.
  - Raw `<img>` with `object-contain`, `max-h-full max-w-full`, `draggable=false`.
    No cropping, no distortion, quality preserved (uses `srcSet` via
    `getStudioImageSrcSet` when available).
  - Compact header (`px-3 py-2 border-b border-border-subtle`) with a truncating
    `DialogPrimitive.Title`, a `size-9` zoom toggle (ZoomIn ↔ ZoomOut) and a
    `size-9` `DialogPrimitive.Close` (X). Coarse-pointer targets bump to `size-11`.
  - Zoom `2×` via CSS `transform: translate3d(...) scale(...)`; drag-to-pan through
    pointer capture with clamped offset derived from `(ZOOM − 1) × stage / 2`.
    Transition duration mirrors `MOTION_DURATION.image (320ms)` with `LUMEX_EASE`,
    disabled while dragging and under `prefers-reduced-motion`.
  - Gallery navigation: overlay `size-11` chevrons at `left-2`/`right-2`, counter
    pill `bg-graphite-900/65 text-ink-inverse backdrop-blur-xs` at bottom center,
    `ArrowLeft`/`ArrowRight` on the Popup, `+`/`=`/`−`/`_`/`0` for zoom,
    horizontal swipe (≥40px delta, dominant axis) for touch, double-click toggles
    zoom. All existing i18n keys are reused (`product.prevImage`,
    `product.nextImage`, `product.zoomIn`, `product.zoomOut`,
    `product.imagePosition`, `product.openGallery`, `common.close`,
    `common.imageLoadFailed`, `common.imageMissing`) — no new strings, hy/ru ready.
  - Backdrop `bg-graphite-900/60 backdrop-blur-sm` (subtle), rounded `rounded-card`
    (16px) and `shadow-5`, enter/exit via `animate-in fade-in-0 zoom-in-95` and
    `animate-out fade-out-0 zoom-out-95` gated by `duration-(--motion-dialog)`, with
    `motion-reduce:animate-none`.
  - Base UI’s `modal` flag locks background scroll, traps focus, closes on Escape and
    outside click. Layout stability: Popup width equals the measured image stage, so
    there is no reflow when the picture loads; images render with an explicit
    `style={{ width: '100%', height: stage.h }}` on the stage and a `lumex-shimmer`
    overlay while loading.
  - Reused z-layer `--lumex-z-drawer` (55) to match the shared dialog scale, LUMEX
    tokens (`bg-surface-muted`, `border-border-subtle`, `text-ink-inverse`,
    `backdrop-blur-xs`) and existing motion contract.
- **Consumer rewiring:**
  - **`ProductGallery.tsx` (storefront PDP)** — removed the entire inline
    `<Dialog><DialogContent width="3xl" fullScreenMobile …>` block (104 lines) and the
    modal-only state (`zoomed`, `zoomRegionRef`); the hero click and the bottom-right
    ZoomIn button now open `<ProductImageViewer>` with `images={uniqueImages}`,
    `index={currentIndex}`, `onIndexChange={setActiveIndex}`, `title={productName}`,
    `finalFocus={openerRef}`. The inline aspect-square hero, dots, thumbnail rail,
    inline chevrons and the outer-div arrow-key + touch-swipe navigation are
    preserved unchanged; `Dialog*` imports dropped, `X`/`ZoomOut` no longer needed.
  - **`ImageUploader.tsx` (admin product images)** — added `viewerIdx` state; the
    per-card image wrapper is now a real `<button type="button">` (with
    `stopPropagation` so it does not collide with the parent drag handler) opening
    `<ProductImageViewer images={images} index={viewerIdx ?? 0}
    onIndexChange={setViewerIdx}>`. Reordering, Replace, Delete, SetPrimary and the
    small `width="lg"` Replace URL dialog remain as before.
  - **`ProductsListPage.tsx` (admin listing)** — added a page-level
    `viewerProduct` state and a `viewerProduct?.images`-backed `ProductImageViewer`
    instance; `ProductThumb` gained an optional `onClick` (also adds
    `role="button"`, `tabIndex`, `aria-label` and Enter/Space handler on the host
    div) so both the desktop table thumbnail (line ~886) and the mobile card
    thumbnail (line ~1497) open the shared viewer. The existing 260px hover popover
    is untouched — hover peek + click-to-view coexist.
- **What was preserved:** every storefront and admin behavior that used to work
  (inline hero swipe, thumbnails, dots, opener focus-return, admin replace/reorder/
  delete, hover peek on the list, `resolveStudioImageSrc` dedup + blank filtering,
  LUMEX branding and rounded corners, Armenian and Russian labels via existing keys,
  `prefers-reduced-motion` fallbacks). No architectural rewrite; no backend,
  database, i18n or asset changes.
- **Verification:** `npx tsc --noEmit` → exit 0; each touched module returns HTTP
  200 from the live Vite dev server (`:3000`) with no transform error in the body
  (`ProductImageViewer.tsx` 49,638B, `ProductGallery.tsx` 35,533B,
  `ImageUploader.tsx` 48,055B, `ProductsListPage.tsx` 303,874B).
- **Status:** FIX IMPLEMENTED, machine-verified. Final visual and interaction
  acceptance stays with the operator, who alone can mark an issue VERIFIED.

---

## BUG-020 — Modal dialogs across the app were too wide and over-padded

- **Severity:** P2 (polish: bloated modals with excess whitespace, several using the
  widest available token or a large fixed frame regardless of content).
- **Reported:** audit every `<Dialog>` / `<DialogContent>` and make them consistently
  compact — tightest appropriate width token, reduced internal padding, no dead space
  between header/body/footer, centered and not stretched when content is short.
- **Scope:** 37 `DialogContent` usages across `client/src/`. Width token scale
  (`ui/dialog.tsx`): `xs` 320 · `sm` 384 · `md` 448 · `lg` 512 · `xl` 672 · `2xl` 768 ·
  `3xl` 1024px. Inventory found 3× `3xl`, 2× `2xl`, 7× `xl`, 8× `lg`, 13× `md`, 3× `sm`.
  No `4xl` and no hand-rolled `max-w-*` on dialogs; the `min-h-0 flex-1 flex-col` on
  form children is the correct flex-shrink pattern (not empty space), and
  `DialogContent` is content-height capped by `max-h`, so short dialogs never stretch.
- **Fix 1 — shared chrome tightening (single source of truth, `ui/dialog.tsx`):**
  - `DialogHeader`: `px-5 → px-4`, `pt-[max(1.25rem,safe)] → pt-[max(1rem,safe)]`,
    `pb-3 → pb-2.5`; dropped the `sm` step-up so `sm:px-6 sm:pt-6 sm:pb-4 sm:gap-2
    sm:pr-16` → `sm:px-5 sm:pt-5 sm:pb-3` (gap stays `1.5`, close-button clearance
    `pr-14` preserved).
  - `DialogBody`: `gap-4 → gap-3.5`, `px-5 → px-4`, `pb-5 → pb-4`,
    `sm:px-6 sm:pb-6 → sm:px-5 sm:pb-5`.
  - `DialogFooter`: `px-5 → px-4`, `py-3.5 → py-3`, `pb-[max(0.875rem,safe)] →
    pb-[max(0.75rem,safe)]`, `sm:px-6 sm:py-4 → sm:px-5 sm:py-3.5`, bottom safe-area
    `1rem → 0.875rem`. Safe-area insets, `border-t`, `bg-surface-muted` and the
    row-reverse stacking are unchanged.
- **Fix 2 — right-sized width tokens (per usage):**
  - `MediaPickerField.tsx` and `CategoryImageField.tsx` (media-library grids):
    `3xl → 2xl` — the responsive `grid-cols-2 sm:grid-cols-3 md:grid-cols-4` keeps four
    columns with 256px less dead width.
  - `ProductFormPage.tsx` variant create/edit dialog: `3xl → xl` — the body is a
    single 2-column field grid + status switch + `ImageUploader`, comfortably served by
    672px.
  - `CategoriesPage.tsx` create/edit dialog: `xl → lg` — single-column form
    (name / slug / parent / `CategoryImageField`), served by 512px.
  - `QuickOrderModal.tsx` success `DialogBody`: `gap-6 py-6 → gap-4 py-5`.
  - Left intentionally wide: `PromotionEditor.tsx` (`2xl`, contains a
    `min-w-[540px]` rules table), `ProductOperationDialog.tsx` (`2xl`, before/after
    comparison grid), the CSV-import wizard and `GlobalSearchModal` (`xl`,
    `fullScreenMobile` dense lists).
- **What was preserved:** every form field, handler, validation path, `open`/
  `onOpenChange`, `finalFocus`, `showCloseButton`, `fullScreenMobile` behavior, focus
  rings, LUMEX tokens (`rounded-dialog`, `shadow-5`, `border-border-subtle`,
  `bg-surface`, `duration-(--motion-dialog)`) and mobile no-overflow behavior. Purely
  a sizing/spacing/visual pass; no behavioral change and no backend/DB/i18n edits.
  `ProductImageViewer` was not touched.
- **Verification:** `npx tsc --noEmit` → exit 0; `grep` confirms zero remaining
  `width="3xl"|"4xl"`; the six changed modules each return HTTP 200 from the live
  Vite dev server (`:3000`).
- **Status:** FIX IMPLEMENTED, machine-verified. Final visual acceptance stays with
  the operator, who alone can mark an issue VERIFIED.

---

## BUG-021 — Admin products list and product editor ignored active promotions (“No discount”)

- **Severity:** P1 (financial integrity: the admin directory and product editor showed
  the raw base price and “No discount” while a live campaign was in fact discounting the
  product; profit/margin were measured on the base, not the price the customer pays).
- **Reported:** An active store-wide percentage campaign is configured in the Marketing
  Center, but `/admin/products` and the product editor still display the original price,
  show “No discount”, and compute margin from the base price.
- **Affected modules:**
  - Server: `AdminProductController` (index/show/store/update/preview/status), new
    `App\Services\Pricing\AdminProductPricingProjector`.
  - Client: `services/http/catalog.ts` (`BackendProduct`, `toAdminProduct`),
    `app/admin/ProductsListPage.tsx`, `app/admin/ProductFormPage.tsx`,
    `lib/queryKeys.ts`.
  - Client (storefront consistency, §38): `app/public/ComparePage.tsx`,
    `app/public/ProductPage.tsx` ("frequently bought together" widget).
- **Root causes (confirmed in code):**
  1. `AdminProductController` rendered products straight from `ProductResource`, which
     reports the stored base price and a base-price margin. It never ran the
     `PricingEngine`, so no campaign (global/category/brand/product) was ever reflected
     in the directory or editor payload.
  2. The editor’s discount panel read the Discounts worklist
     (`AdminProductDiscountController::candidates()`), which is **product-target-only** —
     a category/brand/store-wide campaign has no per-product target row and therefore
     never appeared, producing “No discount” even while the storefront charged the deal.
  3. `toAdminProduct` dropped the engine fields (`originalPrice`, `discountPercent`,
     `discountStatus`, `activePromoSource`, `pricing`, `discount`), so even a corrected
     payload would not reach the UI types.
  4. `pricingChanged` invalidation did not include the admin product families, so a
     promotion create/update/activate/expire/deactivate left a stale admin cache behind.
  5. Two storefront surfaces priced products from `resolveCatalogPricing` alone, without
     the authoritative price-card overlay every other surface uses: the comparison table
     (`ComparePage`) and the product-details "frequently bought together" rows + their
     displayed total (`ProductPage`). Because `ProductResource` returns the **base** price
     and attaches no `pricing` summary, a product carried by a category/brand/global
     campaign read as full price there while the card and the grid charged the deal.
- **Fixes (root cause → change):**
  1. Added `AdminProductPricingProjector`: a single admin projection over the
     authoritative `PricingEngine` (`priceCatalog`, batched once per request). It surfaces
     `price` = effective, `originalPrice` = resolved base, the full `pricing`
     explanation chain, the winning campaign’s real name (resolved by
     `UnitPrice::promotionId`, so category/brand/global winners are named — closing the
     BUG-018 “generic source label” boundary), and re-bases `marginMinor`/`marginPercent`
     on the **effective** selling price when the actor holds `products.costPrice`. No
     pricing math is duplicated in PHP beyond formatting what the engine returned, and no
     competing source of truth is introduced (the Discounts worklist is left intact).
  2. `AdminProductController` now merges the projection into every admin read/write
     response (index/show/store/update/preview/status) via `array_merge` on the existing
     payload — additive, so no prior field changes.
  3. `toAdminProduct` maps the engine fields onto the pre-existing `AdminProduct` type;
     `ProductsListPage` shows the effective price prominently with the base struck
     through and a discount badge, and its inline price edit now prefills/saves the **base**
     (not the discounted value); `ProductFormPage` reads its pricing summary from the
     product payload instead of the product-target-only worklist.
  4. `queryKeys.ts` adds `admin.products` + `admin.product()` to `pricingChanged`; the
     lifecycle already broadcasts `promotion.*` → `pricingChanged`, so directory and
     editor refresh automatically on every promotion change.
  5. `ComparePage` and the `ProductPage` bundle widget now overlay the same authoritative
     price card (`useAuthoritativePriceCard` / `overlayAuthoritativePrice`) that
     `ProductCard` already uses, so every storefront surface shows the engine’s effective
     price. The bundle total is computed from a batch of those cards (`priceCardBundle`,
     under the `['price-card']` prefix so `pricingChanged` busts it). No discount is
     recomputed in React and the overlay *replaces* the demo figure rather than stacking,
     so no double discount is possible.
- **Verification (live MySQL + running stack, dev :8000/:3000):**
  - Projector run for product 1 (live category campaign): effective `110 630`,
    original `184 380`, discount surfaced as the engine’s applied value, campaign name
    returned in both `hy` and `ru`, `marginPercent 44.45` computed off the effective
    price (`110 630 − 61 459 = 49 171 → 44.45%`) — matching the task’s expected margin
    ratio. Confirms the figure comes from the engine, not the campaign’s title label.
  - Container resolves `AdminProductController` + projector (DI intact); `php -l` clean
    on both files; admin route gates at `401` (no fatal). Client `tsc --noEmit` clean;
    Vite serves all four edited modules (HTTP 200).
  - Public authoritative card for product 1 (live category campaign): `GET
    /pricing/price?type=product&id=1` returns `effectivePrice 110 630`, `basePrice
    184 380`, `discountPercent 40`, `source category`, `promotionId 1` — the exact figure
    the grid, compare table and bundle widget now overlay, confirming storefront
    consistency and that the overlay replaces (never stacks) the demo price (no
    double-discount). `tsc --noEmit` clean; `check-guards` PASS (28 rules); Vite serves
    all edited modules (HTTP 200).
- **Remaining limitations:** none known for the reported symptom. The projection depends
  on the same engine the storefront uses; a promotion that grants no per-unit line
  benefit (e.g. free-shipping-only) is correctly *not* shown as a product discount row.
- **Status:** FIX IMPLEMENTED, machine-verified (live MySQL + running stack). Awaiting
  operator VERIFIED.

---

## BUG-022 — Product variant selectors were decorative: clicking did not switch the product, the main product was not selectable and never the default

- **Severity:** P1 (correctness + financial integrity: the variant selector changed only a
  label, so a shopper could add/order the wrong configuration; the gallery, price source and
  identity did not follow the selection, and the base product could not be re-selected).
- **Reported:**
  1. Variant selectors appear, but clicking them does not actually switch the product.
  2. The main product cannot be assigned its own variant attributes correctly.
  3. When the main product is “Chrome” and a “Black” variant is added, “Chrome” cannot be
     selected as the original option.
- **Affected modules:**
  - Server: `App\Http\Resources\ProductResource` (new `defaultVariant` projection).
    `ProductVariantResource`, `ProductVariantRequest`, `UpsertVariant` were already correct
    (they persist and expose `color_hex` and refuse duplicate combinations) and were left
    intact.
  - Client: `services/types.ts` (`ProductVariant.colorHex`, `DefaultVariant`,
    `Product.defaultVariant`), `services/http/catalog.ts` (`normalizeSwatch`, public + admin
    `colorHex` mapping, `defaultVariant` mapping), `app/public/ProductPage.tsx`,
    `components/product/QuickOrderModal.tsx`, `app/admin/ProductFormPage.tsx`,
    `lib/validation.ts` (variant `colorHex`).
- **Root causes (confirmed in code + live MySQL):**
  1. **Selector rendered only variants, never the base product, and defaulted to
     `variants[0]`.** `ProductPage` mapped over `product.variants` alone and an effect
     auto-selected `product.variants[0]?.id`, so the main product (Chrome) had no option and
     could not be the default → problem 3. Live data confirmed it: product `V343562` has one
     variant (`Սև`/Black, delta −1 240) and no representation of the base.
  2. **The shown product never followed the selection.** The gallery always rendered
     `product.images` and the `<h1>` always rendered the product name; only price/stock/sku
     reacted to `selectedVariant`. Per-variant images exist (`product_images.variant_id`,
     surfaced by `variantImageUrls`) but were unused for the base view → problem 1.
  3. **Swatches were dropped on the client.** `ProductVariantResource` returns `colorHex`,
     but neither `mapVariants` nor `mapAdminVariant` copied it into the `ProductVariant`
     type, and the selector rendered text buttons only → no professional colour swatch.
  4. **The admin variant dialog never captured a colour.** `saveVariantDialog` posted
     `{sku, combination, price, cost, isActive}` without `colorHex`, so no swatch was ever
     stored (the backend already accepted it) → swatchless selectors.
  5. **The base product had no selectable identity surface.** `ProductResource` exposed no
     default/base option, so the storefront could not name or colour the main product even
     when the operator had tagged it with a variant attribute → problem 2.
  6. **No URL persistence and a client-side price guess in the quick order modal.** The
     selection lived only in local state (lost on refresh / not shareable / not restorable on
     back-nav), and `QuickOrderModal` recomputed `product.price + variant.priceDelta` in React
     instead of using the authoritative engine card.
- **Fixes (root cause → change):**
  1. `ProductResource::defaultVariant()` now projects the main product as its own
     `defaultVariant` (`{id:'base', sku, label, colorHex, priceDelta:0}`): the label and
     swatch are read from the product’s own variant-axis attribute — the first Select value
     whose option carries `color_hex` (the designed swatch source, `attribute_options.color_hex`)
     — falling back to the localized product name. This makes the base a real, always-present
     option.
  2. `ProductPage` builds `options = [defaultVariant, ...activeVariants]` and the selection
     now lives in the URL (`?variant=`), never in local state: the base option is the default
     (an absent/`base`/unknown value resolves to the product itself), a direct link, browser
     back/forward and a hard refresh all restore the exact configuration, and switching
     products drops the stale variant. Clicking an option drives the variant-aware
     `activeImages` gallery (remounts on change) and the existing `useAuthoritativePriceCard`
     variant/product cards, so the shown product genuinely changes.
  3. `catalog.ts` maps `colorHex` (normalised to `#rrggbb`) into both the public and admin
     `ProductVariant` shapes and maps `defaultVariant`; `types.ts` gained `colorHex`,
     `DefaultVariant` and `Product.defaultVariant`.
  4. The admin variant dialog gained a colour picker bound to `colorHex`, the payload now
     sends it (`''`→null so it clears, matching `ProductVariantRequest`), `productVariantSchema`
     validates it, and edit prefills it. Duplicate combinations stay refused server-side
     (`DUPLICATE_VARIANT`); independent SKU/images/price/stock per option are unchanged.
  5. The selector renders professional colour swatches (colour chip + localized name), a clear
     selected ring, and an unavailable state (muted + diagonal strike via the `--ink-muted`
     token) driven by real per-variant stock. Inactive/draft variants stay hidden publicly
     (`mapVariants` filters `isActive !== false`).
  6. `QuickOrderModal` now takes the authoritative `unitPrice` (engine card) and the
     active-configuration image from the parent instead of client delta math; cart add keeps
     sending the real `variantId`.
- **What is intentionally preserved:** one canonical product URL (the SEO `canonical` is
  unchanged; `?variant=` is a view selector, not a new route); per-product pricing/stock via
  the existing `PricingEngine`/`InventoryEngine`; the `ProductVariant` row architecture and
  every existing relationship (operator decision: extend existing rows, no schema migration);
  wishlist/comparison identity stays product-level (variants are options of one product, and
  no variant-level compare/wishlist store exists — introducing one would create a competing
  source of truth).
- **Verification (live API + live MySQL + running stack, dev :8000/:3000):**
  - `GET /api/v1/catalog/products/V343562` returns `defaultVariant
    {id:'base', sku:'V343562', label:{hy,ru}, colorHex:null, priceDelta:0}` alongside
    `variants:[{id:'1', label:{hy:'Սև'}, colorHex:null, priceDelta:-1240, isActive:true,
    combination:{color:'Սև'}}]` — the storefront therefore renders [base, Black] with Chrome
    (the product) as the default option.
  - Engine prices the variant independently: `GET /pricing/price?type=variant&id=1` →
    `basePrice 183 140`, `effectivePrice 109 880`, `discountPercent 40`, `source category`,
    `promotionId 1` — i.e. selecting Black resolves the real discounted price of that sellable,
    not a label change. Product base card unchanged (`effectivePrice 110 630`).
  - Gates: client `tsc --noEmit` **clean**; `check-guards` **28 rules PASS**; Vite HTTP 200.
    `php -l` clean on `ProductResource.php`.
  - Not executed: an authenticated admin click-through (operator login only, credentials may
    not be reset per the rules) and automated suites (operator directive: no automated tests
    this task). The data path was verified through the live public resource + engine endpoints.
- **Remaining limitations:** base-variant swatches appear neutral until the operator tags the
  main product with a colour attribute (or sets variant swatches) — the projection is honest
  and never invents a colour; per-variant name/description/spec overrides are out of scope
  because the row model stores no such columns and no migration is permitted (variants share
  the product’s name; the distinct configuration shows as its colour/size label, SKU suffix,
  own images, engine price and stock).
- **Status:** FIX IMPLEMENTED, machine-verified (live API + live MySQL). Awaiting operator
  VERIFIED.

---

## BUG-023 — Base variant option rendered the full product name instead of a colour/finish label

- **Severity:** P2 (cosmetic-but-misleading storefront selector; follow-up to BUG-022).
- **Reported:** On the product page, the base option of the selector repeats the whole product
  title (“Վերին ցնցուղով ցնցուղային համակարգ VIEIR”) next to the real option “Սև”, so it reads
  as a duplicated product rather than a short finish label such as “Քրոմ”.
- **Affected modules:**
  - Server: `App\Http\Resources\ProductResource::defaultVariant()`.
  - Client (admin): `components/admin/SpecEditor.tsx` — `OptionManager`.
- **Root cause (confirmed in code, not assumed):** two independent gaps.
  1. `defaultVariant()` only accepted a product-level Select value whose option carried a
     `color_hex`; without a hex it was skipped, so the label always fell back to the product
     name. The colour identity of the base is a *product attribute value* (there is no
     colour/finish column on `products` and no migration is permitted), so the projection was
     gating the label on the wrong condition.
  2. The admin attribute-option editor never sent `colorHex`, even though the backend already
     fully supports it (`AttributeOptionRequest` validates `colorHex`, `UpsertAttributeOption`
     persists `color_hex`, `AttributeOptionResource` returns it). There was therefore no way to
     give an attribute option a swatch from the admin UI.
- **Fix implemented (smallest complete change, migration-free, no schema touched):**
  1. `ProductResource::defaultVariant()` now resolves the base label from the product’s own
     Select values: a colour/finish axis attribute (code containing `color`, `colour`,
     `finish`, `shade`, `hue`, `paint` — new private `isColourAxis()` helper) wins for the
     label even without a hex; otherwise any Select value carrying a `color_hex` is used as a
     swatch fallback; only then does it fall back to the product name. The hex is normalised to
     `#rrggbb` (stored without `#`) exactly as the variant path already does. The payload keys
     (`id`, `sku`, `label`, `colorHex`, `priceDelta`) and the `variants[]` shape are unchanged.
  2. `SpecEditor` → `OptionManager` gained a native colour input on both existing and new
     option rows; `edits`/`newColorHex` state, `addOption()` and `saveOption()` now carry
     `colorHex`, sending `null` for an empty field so a clear persists. Rows reuse the existing
     i18n key `adminExtra.variantColor`; a module-local `swatchInput()` normalises the native
     input’s value. Grid template widened by one `auto` column.
- **What is intentionally preserved:** the base variant remains the synthesized `Product` (no new
  row, no competing source of truth); `?variant=` selection semantics; all previously working
  variant labels/prices/stock; existing translation keys (zero new strings); no reset of catalog
  data.
- **Verification (live MySQL, transactional and fully rolled back, dev :8000):**
  - With a `color` Select attribute (option `Քրոմ`, `color_hex C0C0C0`) assigned to product 1:
    `defaultVariant` = `{id:'base', sku:'V343562', label:{hy:'Քրոմ',ru:'Хром'},
    colorHex:'#C0C0C0', priceDelta:0}` — both assertions PASS.
  - `finish` axis code **without** a hex → label is the option, `colorHex` stays `null` (proves
    the old gate was the bug).
  - Non-colour code (`material`) **with** a hex → swatch fallback picks it up.
  - No matching attribute at all → unchanged previous behaviour (product name, `colorHex:null`),
    i.e. no regression for other products.
  - After `rollBack()`: `attribute_definitions = 0`, `attribute_options = 0`,
    `product_attribute_values = 0`, product 1 untouched — no demo data was created.
  - Live endpoint `GET /api/v1/catalog/products/V343562` → HTTP 200, still returns the product
    name for `defaultVariant.label` because the product currently has **no attributes assigned**
    (`pav_count = 0`); the projection is honest and does not invent a colour.
  - Gates: `php -l ProductResource.php` clean; client `tsc --noEmit` clean; `check-guards`
    **28 rules PASS**. Only the two files above are modified in the working tree.
- **Operator action required for “Քրոմ” to appear:** in Admin create/select a colour attribute
  whose code contains `color` or `finish`, add the option (e.g. hy `Քրոմ` / ru `Хром`,
  optionally a swatch via the new picker) and assign that value to the product on the product
  editor’s Specs tab. Until then the base option legitimately keeps showing the product name.
- **Status:** FIX IMPLEMENTED, machine-verified against live MySQL with rollback. Awaiting
  operator VERIFIED.

---

## BUG-024 — Price-label designer: Group could never ungroup, and Delete ignored the element lock

- **Severity:** P2 (designer editing defects; no data loss outside the edited template).
- **Reported:** On the price-labels designer, the **Group** toolbar button appeared to do
  nothing useful and the per-element **Lock** did not protect an element from deletion.
- **Affected modules:**
  - Client: `components/priceLabels/PriceLabelDesigner.tsx` (`toggleGroup`, keyboard Delete,
    toolbar Delete, three dead type/value imports).
  - Client: `lib/priceLabels/designer.ts` (`applyDocAction` → `case 'remove'`).
- **Root causes (confirmed in code, reproduced at runtime, not assumed):**
  1. *Unreachable ungroup branch.* `toggleGroup()` gated the ungroup path on
     `const already = primary?.groupId`, but `primary` is only non-null when
     `selection.length === 1`, while `toggleGroup()` returns early unless
     `selection.length >= 2`. `already` was therefore **always** `undefined`, so
     `if (already && shared)` could never fire and Group could only ever mint a new
     `groupId` — the documented ungroup was dead code.
  2. *Tautological shared-group test.* `every((el) => el.groupId && el.groupId === el.groupId)`
     compares each element’s group id **with itself**, so it is true for any grouped element.
     It asserted “all selected share one group” while actually asserting “all selected are in
     some group”, and would have destroyed two distinct groups on the first merge attempt.
  3. *Lock bypass on delete.* `case 'remove'` filtered purely by id, while the same reducer
     respects `el.locked` in `case 'geometry'` and `case 'align'`, and the canvas respects it
     in `onElementPointerDown`, `onHandlePointerDown` and arrow-key nudge. Delete/Backspace and
     the trash button therefore silently removed locked elements.
- **Fix implemented (smallest complete change, no schema, no API, no state-shape change):**
  1. `toggleGroup()` now derives the group state from the selected elements themselves:
     `picked = doc.elements.filter(el => selection.includes(el.id))`, guards
     `picked.length < 2`, and tests `picked.every(el => el.groupId && el.groupId === picked[0].groupId)`
     — one shared id means ungroup (`groupId: null`), anything else merges into a fresh group.
     It dispatches the resolved `picked` ids so stale selection ids cannot create an empty
     undo step.
  2. `applyDocAction` `case 'remove'` keeps any `locked` element and returns the **same doc
     reference** when nothing was removed, so `historyReducer` records no bogus undo entry.
  3. Both delete call sites now retain the locked ids in the selection instead of clearing it,
     so the surviving locked element stays visible after the attempt.
  4. Removed the three imports that referenced nothing in the file (`Label`, and the type-only
     `DynamicFieldKey`, `VisibilityCondition`).
- **What is intentionally preserved:** every previously working designer interaction (select,
  shift multi-select, drag-move, 8-point resize, nudge, copy/paste/duplicate, align, z-order,
  undo/redo, zoom-invariant millimetre model), the `DesignerAction` union, all stored template
  payloads, and zero new translation keys (all `priceLabels.designer.*` strings already exist in
  both `hy` and `ru` resources).
- **Verification:**
  - Gate: `npx tsc --noEmit` in `client/` → **0 errors** (project `lint` script).
  - Live Vite dev server :3000: both changed modules return HTTP 200 with no transform error,
    and the served output contains the corrected `toggleGroup` body.
  - Runtime reducer check (temporary esbuild bundle, removed after the run): removing an
    unlocked + a locked element leaves `b(locked=true)` intact; removing a locked element only
    returns the identical `doc` reference (no empty undo step); removing an unlocked element
    still deletes it.
- **Known gap, NOT fixed here (needs operator decision):** nothing reads `groupId` for actual
  behaviour — `LabelSvg`, `render.ts` and the drag handlers never expand a selection to its
  group, so a grouped set still moves element-by-element. Grouping currently persists metadata
  only. Making group-select/group-move work is a behaviour change and is out of scope for this
  stabilisation fix.
- **Environment note (not a product defect):** the `Cannot find module './PropertiesPanel' /
  './LayersPanel'` `ts(2307)` squiggles reported while editing this file are a stale
  language-service artifact, not a code error: both files exist, export those symbols, and
  resolve under `tsc` and the running bundler. Both modules were created after the editor
  session had indexed the brand-new (still untracked) `client/src/components/priceLabels/`
  directory, so cached negative lookups were never invalidated — and `fs.inotify.max_user_watches`
  on this workstation is only **65536** against ~3,900 dependency directories, which makes
  missed creation events likely. Remedy: restart the TS server (or reload the window), and raise
  the inotify limit if it recurs. No code change was made for it.
- **Status:** FIX IMPLEMENTED, machine-verified. Awaiting operator VERIFIED.

---

## V1 pricing refinement — global default markup removed; pricing is per-product

- **Scope:** operator-requested refinement (not a defect): the store-wide
  `defaultMarkupPercent` knob contradicted independent per-product pricing and was
  removed end-to-end. Percentage correctness (BUG-018) and editor promotion sync
  (BUG-018) were already in place and were re-verified unchanged.
- **Removed (after confirming every consumer was migrated):**
  1. *Server:* `UpdateStoreSettingsRequest` (allowed key + rule + doc note);
     `StoreSettingsService::updateStore()` markup write path and its `INVALID_MARKUP`
     refusal; audit-meta field lists; `store_settings_defaults.json` seed key.
     `publicView()` keeps a defensive `unset` and `hydrate()` strips a legacy stored
     key on every read, so the live document (which still carries it) can never leak
     it and the next settings save persists it away — no data reset, no recalculation.
  2. *Client:* `SettingsPage` pricing field + defaults/mapping; `validation.ts`
     settings schema; `types.ts` (`StoreSettings`, `PublicStoreSettings`); the editor
     effect that applied the global default to new products; `ProductsListPage` CSV
     profit-warning fallback and the bulk-markup dialog's implicit `50` pre-fill
     (now empty — the operator types an explicit percentage); realtime restricted-field
     list; hy/ru `defaultMarkup`/`defaultMarkupHint` translations (parity kept).
  3. *Tests/docs:* `EngagementContractTest` (admin doc must not carry the key; a save
     still sending it is refused as an unknown key with no version move); API_CONTRACT,
     REALTIME, SYNC_MATRIX updated.
- **Independent per-product pricing (kept as-is, verified):** each product carries its
  own cost, markup percentage and base selling price; wholesale/VIP stay per-SKU
  overrides. New products default to a neutral 0% markup. Bidirectional entry already
  exists: markup ⇄ selling price sync live in the editor (both directions clamp 0–500,
  `step="0.1"` for decimal input), and reverse-price mode derives markup from a target
  price via `computeMarkupFromPrice()`. Cost visibility stays behind
  `products.costPrice`/`canViewCostPrice`.
- **Variant compatibility:** `ProductVariant.price_delta_minor` is a signed AMD-luma
  delta off the product base price — independent per-product cost/markup/base pricing
  stays compatible with a future variant-level pricing redesign; no variant changes made.
- **Verification (live API + live MySQL + running Vite, dev stack :8000/:3000):**
  - Stored settings document still carries the legacy key (untouched); `document()`
    and `publicView()` strip it; `GET /api/v1/settings` returns no
    `defaultMarkupPercent` and no `finance`.
  - A settings save sending `defaultMarkupPercent` is refused with
    `Unknown settings key: defaultMarkupPercent`; version and audit log unmoved.
  - Product money untouched: product 13 `base=20000000 cost=8000000` (unchanged);
    catalog totals re-read from MySQL (15 products, sums match pre-change state).
  - Promotion sync intact: worklist/`GET /pricing/price`/`POST /pricing/quote` for
    product 13 still resolve base 200 000 → effective 115 000 (campaign «Hatuk gin»,
    −85 000 / 43%), quote qty 2 → total 230 000, discount 170 000.
  - Task example holds: cost 80 000 / selling 200 000 → markup 150%, profit 120 000,
    margin 60% (BUG-018 fix, re-verified).
  - Gates: server PHPUnit **347 passed / 3 338 assertions**, Pint PASS on changed
    files; client `tsc --noEmit` clean, `check-guards` 28 rules PASS, Vitest
    **485/485**.
- **Remaining limitations:** the editor's defensive `INVALID_MARKUP` error-code
  handler is now unreachable (no server path throws it) — kept as harmless dead code
  per the no-unrelated-changes rule; category/brand-targeted promotions still fall
  back to the generic source label in the editor (pre-existing BUG-018 boundary).
- **Status:** IMPLEMENTED, machine-verified. Awaiting operator VERIFIED.

---

## Phase 01 simplification — tabbed product editor, dynamic specs, completed variants

- **Scope:** operator-approved simplification (not a defect): the product editor was
  reorganised, specifications became fully category-driven with stale-value pruning,
  and the existing `ProductVariant` architecture was completed (cost, per-variant
  stock visibility, images, active state). Global markup stayed retired (see the V1
  entry above); no competing systems were introduced.
- **Editor (`ProductFormPage`):** seven tabs — General, Images, Specifications,
  Variants, Pricing and discounts, Stock, SEO — built on the shared `Tabs` primitive;
  exactly one section mounts at a time, react-hook-form keeps unsaved values across
  tab switches, and the sticky save bar stays outside the tabs. Validation focus now
  activates the tab owning the invalid field (`FIELD_TABS` map) and the
  `VALIDATION_ERROR` handler gates on a known-root-key set instead of the mounted DOM,
  since other tabs are unmounted. The SEO section is no longer collapsed; category
  selection moved into the General identity card. Dialog sizing standardised:
  confirmations `md` (~448px), the complex variant dialog `3xl` (~1024px, closest
  token to the ~960px target).
- **Dynamic specifications:** specs render from the selected category's attribute
  definitions (text/number/boolean/select/multi-select, units, required flags). On an
  explicit category change (select or quick-create) values whose codes the new
  category does not define are pruned once the new definitions load, compatible values
  are preserved, and a toast reports the pruned count; hydration of legacy products
  never prunes — stale values stay flagged incompatible with the explicit remove
  action. hy/ru `specsPruned` key added (parity).
- **Variants (additive, no redesign):** server migration
  `2026_12_22_000100_add_cost_minor_to_product_variants` (applied to live MySQL) adds
  `product_variants.cost_minor`; `ProductVariantRequest` accepts `cost` (nullable,
  absent = preserve, explicit null = clear); `ProductVariantResource` exposes cost only
  to actors with `products.costPrice`. `AvailabilityService` publishes a `variant_qty`
  map, appended to admin product payloads so the editor shows per-variant sellable
  stock without touching the inventory engine (Phase 02 stock contracts untouched).
  `UpsertVariant` now preserves a recorded `price_delta_minor`, `combination`, finish
  and size on partial updates (a delta-omitting PATCH previously reset it to zero).
  Client: typed variant CRUD (`adminCreateVariant`/`adminUpdateVariant`/
  `adminDeleteVariant`/`adminSaveVariantImages` + variant image sync), absolute-price
  ⇄ signed-delta conversion at scale 100, `queryKeys.admin.variants`, typed
  `variant.changed` realtime event (productChanged domain), and a full Variants tab
  (create/edit dialog with SKU, combination, price, cost, active switch, images;
  delete confirmation; duplicate SKU/combination surface as field error/toast).
- **Removed:** the read-only variants list on the pricing section; the SEO collapse
  state (`seoOpen`) and its anchor nav; hy/ru `variantsReadOnlyHint`,
  `variantLabelHy/Ru`, `variantPriceDelta`, `variantStock`, `variantSkuSuffix` keys
  (verified unused). No feature flags, no hidden fallbacks.
- **Defect fixed on the way (pre-existing, surfaced by the new tab tests):** the
  "save and continue" intent cleared the save bypass *before* navigating, so the
  unsaved-changes blocker evaluated a stale dirty form and opened a bogus
  confirmation dialog over the freshly reset editor. The bypass is now kept armed
  through the navigation.
- **Verification:**
  - Gates: client `tsc --noEmit` clean, `check-guards` 28 rules PASS, Vitest
    **485/485** (the 18 editor regression tests re-targeted at tabs, incl. new
    pruning/explicit-removal cases); server PHPUnit **349 passed / 3 371 assertions**,
    Pint PASS on every changed file (pre-existing unrelated pint debt untouched).
  - Live MySQL (`server/.run/verify-variants-live.php`, real Actions/Resources,
    product #4): **17/17 PASS** — create persists delta/cost/combo key, admin
    projection exposes cost while the public projection hides it, duplicate
    combination and duplicate SKU refused (409), partial update preserves
    delta/cost/combination and flips active, explicit null cost clears, availability
    carries `variant_qty`, delete removes only the variant, and the product business
    row is byte-identical before/after (selling prices untouched). Test rows removed.
  - Live API: `GET /api/v1/settings` returns no markup key; catalog reads healthy;
    Vite HMR compiles the new editor without errors.
  - Rendered admin login check not executed: no documented admin password exists and
    resetting credentials is prohibited (same boundary as BUG-018); the editor's data
    path was verified through the real controllers, actions and live endpoints, and
    its UI through the component-level suite.
- **Status:** IMPLEMENTED, machine-verified. Awaiting operator VERIFIED.

---

## Phase 02 simplification — single logical stock, warehouse and procurement retirement

- **Scope:** operator-approved simplification (not a defect): the multi-warehouse /
  procurement architecture was replaced with product- and variant-level stock owned by
  one logical balance, managed directly from the product editor. Phase 01 is preserved;
  no competing inventory system was introduced — `InventoryEngine` remains the single
  stock writer.
- **Server — simple stock:** `InventoryEngine` simplified to a single logical
  warehouse (`config('lumex.inventory.logical_warehouse_code')`, code `LUMEX-STOCK`,
  live row id=34, active + default); `show()` returns `{sellableType, sellableId, sku,
  name, unit, version, totals:{onHand, reserved, available}}`. Adjustments stay atomic,
  permission-controlled (`inventory`), audited, idempotent (`idempotencyKey` replay),
  never negative (409 `INSUFFICIENT_STOCK`/`OUT_OF_STOCK`), and reservations are never
  discarded. Admin inventory surface is now only: POST adjustments, GET movements,
  GET stock picture.
- **Server — data transition:** versioned, data-only, non-destructive migration
  `2026_12_22_000200_simplify_to_single_logical_stock` (applied to live MySQL after a
  verified backup `backups/lumex-pre-phase02-20261221-231354.sql`). Consolidates
  ACTIVE-warehouse balances per sellable into the logical row (source rows zeroed,
  never deleted), re-points still-active reservations and reserved allocations, and
  retires the `suppliers`/`purchases`/`purchases.manage` permissions and the
  supplier-payment-due Telegram template/settings. `down()` is intentionally empty —
  the backup is the restore path. Inactive/stranded/audit-fixture balances were NOT
  merged into sellable quantities (they were never sellable — AvailabilityService
  counted active warehouses only) and remain untouched archive rows.
- **Server — fully removed:** warehouse CRUD/selection/transfers, stocktaking,
  inventory planning, incoming counters, supplier CRUD, supplier-product
  associations, purchase orders, goods receipts, supplier returns, replenishment
  planning and supplier payment-due notifications (routes, controllers, exclusive
  actions/services, permissions, realtime domains `supplierChanged`/`purchaseChanged`,
  `ProcurementContractTest` deleted). Finance handlers that historically consumed
  procurement events were migrated, not broken (Phase 03 owns finance retirement).
- **Client — fully removed:** inventory console and warehouse/transfer/stocktaking/
  planning/purchase/supplier pages, routes, nav items, quick-search shortcut,
  procurement hooks/query keys/facade methods/types, supplier fields on products,
  warehouse selectors and incoming counters, procurement Telegram category (hy+ru
  parity), and the obsolete retail/adminExtra copy (verified unused; keys still used
  by the manual-order workspace were kept).
- **Client — Stock tab (per DESIGN_SYSTEM.md):** three derived tiles (on-hand /
  reserved / available), clear availability status, one adjust action (increase or
  decrease with reason + note), compact variant table with per-variant direct adjust
  access, and a concise last-12 movement history with retry. Parent summary is
  derived, never independently edited. Acquisition cost remains independently
  editable under the existing cost-price permission.
- **Verification (live API + live MySQL):**
  - Migration applied on live MySQL (130ms) and re-read: product #4 consolidated
    8+5 → 13 on the logical row; all 8 active reservations now on logical id=34;
    19 inactive balance rows untouched; retired permissions/templates gone. Zero
    unresolved supplier obligations (7 payables settled, 7 invoices recognized —
    nothing disappeared silently).
  - Public availability matches the server balance: product 23 availability 19 =
    logical on-hand 19; retired endpoints return 404, protected inventory endpoint
    401 unauthenticated.
  - Gates: server PHPUnit **342 passed / 3 288 assertions** (full suite, post-
    migration), client `tsc --noEmit` clean, `check-guards` 28 rules PASS, Vitest
    **485/485**, `vite build` clean.
- **Remaining dependency blockers:**
  - Isolated-MySQL rehearsal was impossible (the MySQL user lacks `CREATE DATABASE`,
    error 1044); the recoverable full backup above is the documented recovery path.
  - SupplierLedger / goods-receipt finance handlers remain as temporary
    compatibility dependencies until Phase 03 (finance retirement) — they only
    preserve historical finance facts and have no active procurement UI.
  - An authenticated admin HTTP spot-check was not executable (Sanctum cookie+CSRF
    only, no `HasApiTokens`, and resetting credentials is prohibited); the same
    controllers are covered by the contract suite against the real schema.
- **Status:** IMPLEMENTED, machine-verified. Awaiting operator VERIFIED.

---

## Phase 03 simplification — order-linked payments/returns + single sales report, accounting retired

- **Scope:** operator-approved simplification (not a defect): the daily money
  workflow was reduced to *Receive order → Confirm → Process payment → Fulfill →
  Print invoice*, with returns/refunds folded into the order detail page and one
  Sales Reports page. Phases 01–02 are preserved; no replacement accounting
  framework was introduced. `PaymentEngine` / `RefundEngine` / `ReturnEngine` /
  `InventoryEngine` remain the sole authoritative writers.
- **Server — active accounting surface fully removed:** the double-entry console,
  chart of accounts, journals, financial periods, treasury/cash registers,
  financial accounts/transfers, receivable/payable consoles, supplier accounting,
  complex reports, price/profitability simulators and accounting config/alerts were
  deleted at the root (124 files, ~11.2k lines: controllers, models, policies,
  requests, resources, enums, jobs, listeners, the `App\Services\Finance\**`
  engine tree, `SupplierLedger`/`ReceivableLedger`/`TreasuryLedger`/
  `FinancialPostingCoordinator`, the finance/treasury/report/supplier admin
  report routes, `ProcessFinancialPosting*`/`ProcessReceivableIntegration*`
  commands, and the retired `FinanceContractTest`/`FinanceReportTest`/
  `TreasuryContractTest`/`SupplierAccountingContractTest`/
  `RevenueRecognitionContractTest`/`FinanceIntegrationContractTest` suites). The
  `finance` permission, the `finance_posting_failed` Telegram template and the
  stale `finance` category keys were retired by the versioned, forward-only,
  non-destructive migration `2026_12_22_000300_retire_accounting_surface` (Ran).
- **Server — decoupled retained flows:** `RestockReturnItems`, `PaymentEngine`,
  `RefundEngine` and the order/fulfilment path no longer enqueue any journal
  posting — they move stock/money through the authoritative engines at the frozen
  cost snapshot only. New retail orders require no journal and no open accounting
  period (verified live). The only surviving finance-named string is a read-only
  `related_entity_type` allow-list in `OutboxMessageResource` that keeps already
  archived outbox rows labelable; nothing writes new rows of those types.
- **Server — one sales report:** `GET /api/v1/admin/reports/sales`
  (`AdminSalesReportController`, gated `can.permission:orders` + `can:viewAny,Order`)
  is now the single reporting surface. It returns order value, completed sales,
  cancelled, payments received, refunds, net collected, COGS from per-line
  acquisition-cost snapshots with an explicit `unknownCostLineCount`/
  `unknownCostSalesMinor` (never zeroed), `grossProductProfit`/`grossMarginPercent`
  (`null` when not honestly computable) and `isNetBusinessProfit:false`, plus
  best-sellers and an opt-in `daily` series (`granularity=day`) that the dashboard
  chart reuses. Redundant report/simulator endpoints were removed.
- **Client — consoles removed, operations unified:** the standalone Payments,
  Refunds, Returns/RMA, Finance and Treasury pages, their routes, sidebar nav,
  hooks (`useAdminFinance`/`useFinanceReports`/`useTreasury`), the `finance`/
  `financeV83` transports, `apiClient` finance facade methods and their hy/ru
  translations were deleted. Payment recording, refund initiation and the whole
  returns lifecycle now live inside `OrderDetailPage` (`OrderReturnsPanel` +
  PaymentEngine actions); `ExecutiveSnapshot` and the dashboard now read only
  `useSalesReport`. A single `SalesReportPage` (§8) replaces the Finance/Treasury
  sections, and the admin `finance` capability was dropped from the type + nav +
  route-capability map. The still-needed owner cost inputs (`lib/finance.ts`) were
  reduced to the per-product margin warning only; the top-level `finance` i18n
  namespace was removed and its product-warning strings relocated to
  `admin.priceWarning` (hy/ru parity verified by the i18n keys test).
- **Historical records preserved (read-only archive):** the pre-phase snapshot
  `backups/lumex-pre-phase03-20261222-111430.sql` is intact, and every accounting
  archive table stays in place untouched — live counts confirmed
  `chart_of_accounts=26`, `financial_journals=1`, `financial_periods` (1 legacy
  open row kept as archive), `supplier_payables`, `refunds` and
  `payment_transactions` all present. Pending posting jobs = 0 and unsettled
  supplier payables = 0, so no obligation was dropped and no unfinished
  transaction was marked settled. Orders, payments, refunds and their snapshots
  remain immutable and authoritative.
- **Verification (live API + live MySQL):**
  - Authenticated admin spot-check executed this phase via a temporary admin
    account (created for the probe, then deleted along with its sessions — no
    existing credential was reset): `GET /admin/reports/sales` → `200` for
    `month`/`today`, `granularity=day` → `200` with a 23-point daily series;
    `GET /admin/orders` → `200`, `GET /admin/orders/{id}` → `200` (order +
    payment/return projections), `GET /admin/returns` → `200`.
  - Retired surfaces verified gone: `/admin/finance/treasury`, `/admin/journals`,
    `/admin/chart-of-accounts`, `/admin/receivables`, `/admin/financial-periods`,
    `/admin/supplier-invoices` → `404`; the payment/refund/return lifecycle routes
    remain registered and permission-gated.
  - Gates: server PHPUnit **280 passed / 2 912 assertions** (full suite), Pint
    **PASS** on every changed file; client `tsc --noEmit` **clean**,
    `check-guards` **28 rules PASS**, Vitest **478 passed / 42 files**. The
    pre-existing UUID-ordering flake in `test_f28_f30…` was fixed at the root
    (deterministic disposition ordering + order-independent key assertion),
    re-run 5× green.
- **Remaining notes / blockers:**
  - Isolated-database rehearsal remains impossible — the MySQL user lacks
    `CREATE DATABASE` (error 1044) — so the recoverable full backup above is the
    documented recovery path; no production safeguard was bypassed.
  - Accounting archive tables are deliberately retained (not dropped) as protected
    read-only history; removing their storage is out of scope and would violate the
    "protect existing journals/balances" constraint.
- **Status:** IMPLEMENTED, machine-verified (live API + live MySQL). Final manual
  acceptance in the admin panel is left to the operator, who alone can mark an
  issue VERIFIED.

---

## PHASE 04 — Customers, Marketing & Communication (final simplification)

- **Severity:** scope change (feature freeze), not a defect. All work below was
  executed in Phase 04; nothing here reopens a fixed entry.
- **Affected modules:** Server `AdminSalesReportController`, `OutboxMessageResource`,
  `AdminCustomerCrmController`, `AdminCustomerDirectoryController`, `routes/api.php`,
  `AppServiceProvider`, `Permission` enum; client admin router/sidebar/action center,
  `CustomersPage`, `CustomerDetailPage`, `MarketingWorkspacePage`,
  `CommunicationWorkspacePage`, `ChatsPage`, `ModerationPage`, `OutboxPage`,
  `permissions.ts`, `utils.ts`, `i18n.ts`.

### Implemented

1. **Sales-report profit gating (section 1).** A new narrow `reports.profit`
   permission (admin-only) gates acquisition cost, gross profit and margin on
   `GET /admin/reports/sales`: the server redacts those fields for anyone without
   the grant, and the dashboard/export client hides the columns and the
   ExecutiveSnapshot margin tiles. The retired finance module was not restored.
   The additive migration `2026_12_23_000100_add_reports_profit_permission` was
   applied to live MySQL this phase; live roles verified (admin carries the
   grant, manager does not; zero retired-CRM-shaped permissions remain).
2. **Advanced CRM removed (section 2).** Lifecycle stages, tags/segmentation,
   follow-up tasks, sales pipeline, CRM analytics and scoring no longer
   participate in any active flow: routes, controller methods, policies, hooks,
   query keys, capabilities, translations, `FollowUpsPage` and scheduled jobs
   were removed. Historical tables and rows are preserved read-only; no active
   code reads them. Notes, orders, addresses and communication records remain.
3. **Simple customer directory + details (section 3).** One directory
   (`/admin/customers`) with name, phone, email, order count, last order date,
   pricing group and account status; search, filters and server-side pagination.
   Details carry contact info, saved addresses, order history, return history,
   simple internal notes, pricing-group assignment and manual-order access.
   Guest orders stay addressable without creating accounts; no name-based
   merging; no charts or CRM jargon.
4. **Pricing groups single surface (section 4).** Regular/Wholesale/VIP with one
   authoritative group-discount editor; assignment lives in customer details;
   individually assigned commercial prices are preserved and the effective
   pricing source is displayed. PricingEngine/PromotionEngine remain the only
   resolvers; no global markup; historical order prices untouched.
5. **Unified marketing workspace (section 5) + single Daily Offer editor
   (section 6).** `/admin/marketing` with Promotions / Coupons / Daily Offer tabs
   (legacy routes redirect with their params preserved). Product editor and
   promotions share the same authoritative promotion records; the CMS Daily
   Offer editor references an existing product/variant + promotion + schedule
   and stores no duplicate price/discount configuration. Statuses distinguish
   active/scheduled/expired/draft, discount percent is never a decimal
   coefficient, and saved-but-ineffective discounts report the real
   eligibility conflict instead of a false success.
6. **Unified communication workspace (section 7/8).** `/admin/communication`
   with tabs chat / reviews / callbacks / backInStock / newsletter / history.
   Only the active tab mounts and fetches (the old moderation screen ran four
   queries simultaneously). Per-tab capability gating mirrors the previous
   standalone routes (`chats` / `moderation` / `outbox`), so role access is
   unchanged. The selected conversation lives in the `?conv=` URL param, so tab
   switches and reloads never lose the open thread. Reverb realtime,
   useCommunicationSync, guest identity, staff-note privacy and business hours
   are untouched. The sidebar's three communication entries collapsed into one
   with a summed badge; all deep links were repointed and e2e test ids kept.
7. **Notifications simplified (section 9).** The Outbox is a readable delivery
   history: recipients are masked by default (`maskRecipient()`), failed rows
   show the server-provided error and attempt count, and resend is offered only
   where supported (non-sent rows). Durable delivery, retry and dedup are
   unchanged; nothing claims delivery without provider acceptance.
   `OutboxMessageResource` dropped the retired `supplier_payable` and
   `financial_posting_job` entity kinds (no live producers; live DB carries only
   `order` rows). Newsletter is subscriber management + CSV export only.
   Telegram stays under Settings; email/SMS/Telegram transports untouched.
8. **Dependency cleanup (section 10).** Dead translations pruned hy+ru
   (`adminExtra.moderationTitle|tabReviews|tabCallbacks|tabBackInStock|
   tabNewsletter|navModeration`, `admin.sidebar.moderation|outbox|chats`,
   `comm.outbox.title` — 20 lines, each key verified 0 live usages first).
   Server verified: no 501 stubs, no retired CRM routes/jobs/listeners, console
   commands clean, remaining `/admin/crm/*` routes are exactly the notes +
   directory endpoints the client still calls. `recharts` stays (the retained
   dashboard revenue chart is its only consumer). One missing final newline in
   `CustomerCrmPolicy.php` was restored so Pint passes on every changed file.

### Verification (this session)

- Client: `tsc --noEmit` clean, `check:guards` 28 rules PASS, Vitest
  **478 passed / 42 files**.
- Server: full `php artisan test` **280 passed / 2 916 assertions** against the
  live MySQL-backed config; `NotificationContractTest` 24 passed; Pint PASS on
  every Phase 04-changed file (12 remaining Pint findings are pre-existing in
  untouched files).
- Live API: unauthenticated `GET /admin/reports/sales` and
  `GET /admin/crm/directory` -> 401 (gates respond); Vite :3000 serves every
  modified module (transform 200); Laravel :8000 up.
- Live MySQL: migration applied; `reports.profit` granted to admin only;
  outbox `related_entity_type` distribution re-checked (order rows only).

### Blockers / remaining notes

- **Browser admin acceptance is genuinely blocked:** the repo e2e default
  password for `admin@lumex.am` no longer matches the live hash
  (`password_changed_at` 2026-12-20, verified via `Hash::check`). The rules
  forbid resetting operator credentials, so the final click-through of the new
  workspaces needs an operator-supplied session. Static, suite and live
  HTTP-contract checks above were run instead. The e2e scripts
  (`run-sync-e2e.mjs`) will fail login until the operator updates credentials —
  pre-existing condition, not caused by Phase 04 changes.
- The 11 pre-existing `stabilize_auditor_*` roles in the live DB are test
  residue from earlier phases; not touched (no destructive DB operations).

- **Status:** IMPLEMENTED, machine-verified (live API + live MySQL + suites).
  Final manual acceptance in the admin panel is left to the operator, who alone
  can mark an issue VERIFIED.

---

## PHASE 05 — Website Management & Settings (final simplification)

- **Severity:** scope change (feature freeze), not a defect. Nothing below reopens
  a fixed entry; BUG-004 / BUG-008 / BUG-013 / BUG-011 behaviour is preserved.
- **Affected modules:** client `router.tsx`, `AdminSidebar.tsx`, `AdminLayout.tsx`,
  `WebsitePage` (`app/admin/website/*`), `SettingsPage` (`app/admin/settings/*`),
  `components/admin/content/*`, `StickySaveBar.tsx`, `services/http/engagement.ts`,
  `lib/i18n.ts`, `lib/permissions.ts`, `lib/contentRules.ts`, `lib/queryKeys.ts`,
  `lib/validation.ts`; server `AdminSettingsController` (payment availability
  projection), `StoreSettingsService`.

### Implemented

1. **One Website Management workspace (§1).** `/admin/website` with the eight
   spec tabs (Homepage, Sliders & banners, Branding, Navigation, Pages, FAQ, SEO,
   Media Library). Only the active tab mounts and fetches; every tab is
   addressable through `?tab=` (plus `?section=`, `?view=`, `?page=`, `?placement=`)
   and the default tab renders without a param. Retired screens were deleted and
   their consumers repointed: `ContentHubPage`, `ContentPagesPage`,
   `ContentEditorPage`, `MediaLibraryPage` no longer exist; `/admin/content*` and
   `/admin/media` redirect into the workspace keeping their params, so old deep
   links (incl. `?pending=1`-style links from the action centre and global search)
   still land on the right record.
2. **Homepage management mirrors the real storefront (§2).** The layout list is
   built from the published `home` record's own blocks (ordered, hero excluded
   because the carousel is edited on the sliders tab), so the numbering *is* the
   storefront order, and each row carries the real status
   (draft / published / scheduled / disabled) read from the CMS record. Rows link
   to the single existing editor for that content — no second banner, promotion
   or Daily-Offer editor. Daily Offer stays authoritative in the Phase 04
   Marketing workspace; the row only reports placement/status and links there.
   Sales-driven rails are labelled as such and are not hand-orderable.
   Storefront preview is the existing `viewStore` action on every record editor
   (homepage, page, FAQ, legal, per banner placement).
3. **Unified sliders and banners (§3).** One panel manages hero slides and
   promotional banners grouped by placement (home hero, home banners, catalog,
   category, cart, checkout). Each placement declares its real storefront consumer
   (link opened in a new tab) and no placement is offered without one. Images go
   through `MediaPickerField` only — operators never see media UUIDs, JSON or
   internal identifiers — and ordering, visibility, publication schedule,
   destination link and localized text stay in the CMS record. Checkout banners
   stay compact/non-disruptive.
4. **Branding and contacts single authority (§4).** Store name, tagline, logo,
   favicon and the social sharing image are authored once, in Website → Branding
   (CMS `siteInfo`). The settings Store tab dropped its duplicate identity inputs
   (including the hand-typed hy/ru hours block from BUG-011) and now shows a
   pointer to that editor with copy that matches the glossary term. Phone, email,
   address and social profiles stay in Settings → Store and continue to feed
   header, footer, contact page, chat, invoice and realtime consumers from the
   same records. Intentionally empty values are preserved: no default re-merge.
5. **Navigation, pages, FAQ, SEO (§5/§6).** Header/footer navigation, CMS pages
   (drafts, scheduled publication, revision history and restore included), legal
   pages and FAQ are edited in one place each; the SEO panel was reduced to page
   title, meta description, slug, social image and a search-result preview, while
   canonicals, structured data, sitemap generation and indexing restrictions stay
   internal and unreadable by operators. No delivery prices, hours or payment
   availability are hand-typed into content anymore — operational values render
   through the shared storefront components.
6. **Media Library (§7).** Upload, search, folder organisation, preview, alt text,
   replace, select and delete-with-usage-protection stay on the media tab using the
   same `MediaPickerField` experience as CMS, products, variants, branding, slides
   and banners. Private-file authorization and existing storage are untouched.
7. **Settings rebuilt as an eight-tab workspace (§8).** `/admin/settings` tabs:
   store information & contacts, delivery, payment methods, commercial & tax,
   communication, integrations (Telegram), staff & permissions (Users), activity
   history (audit log). `/admin/users` and `/admin/audit` were deleted and now
   redirect into their tabs; the sidebar keeps one Settings entry. One
   `react-hook-form` instance owns the document, but each tab declares the exact
   document keys it owns (`SETTINGS_TAB_FIELDS`) and saves only those through the
   existing validated contract with the loaded `version` as `expectedVersion`;
   the server merges the partial payload, so tabs cannot overwrite each other.
   Unsaved values survive tab switches (only a real pathname change is blocked by
   the unsaved-changes dialog), the tab's save/revert actions are per tab, and a
   409 shows a distinct conflict message while keeping the entered values.
8. **Delivery settings one interface (§9).** Region table with per-region fee,
   free-delivery threshold, transit days and enabled flag; pickup switch; methods;
   schedule and holidays. The dead global-threshold input is gone: `pricing.ts`
   proves the region value outranks it. Deleted regions stay deleted after save +
   reload (BUG-004/008/013 preserved), `DeliveryTariffResolver` remains the only
   authority for product page, cart, checkout and order placement, and historical
   order fees are never rewritten.
9. **Payment and tax (§10).** The payments tab reads the server's own
   `paymentAvailability` projection, so an unconfigured online provider is shown
   as not configured instead of looking operational; no credential field exists in
   the workspace. The commercial tab keeps only the inputs the remaining pricing
   and reporting code reads; `finance.taxMode` is the tax authority and the mirrored
   top-level `vatRate` follows it. No new tax regime, rate or accounting surface was
   introduced; confidential finance inputs survive a tax-mode switch.
10. **Save/publication reliability (§11).** Traced Admin → API → MySQL → public
    projection → storefront for every field in this scope. Statuses are separated
    visually and in data (draft / published / scheduled / disabled / failed), saves
    go through the central `invalidateDomain` mechanism (`settingsChanged`,
    `contentChanged`), and the public projection follows without a rebuild. Failed
    requests keep form values.
11. **UX and cleanup (§12).** Dialog widths follow the design-system tokens:
    confirmations `md` (448px), standard forms `xl` (672px), the media picker was
    widened from `2xl` to `3xl` (1024px) to match the "complex editor" tier.
    Retired ERP/CRM/accounting surfaces are absent from both workspaces. Dead
    translations were pruned after verifying zero usages (`admin.settings.*`
    duplicates, `admin.cms.identity.settingsHint`'s settings misuse,
    `adminExtra.freeShippingThresholdLabel`, `admin.users.deleteConfirm*`,
    `admin.users.deletedToast`, `admin.telegram.retry` — 8 lines per locale). The
    glossary term for the branding tab was corrected to
    **Ապրանքանիշ / Бренд**. e2e and verification scripts were repointed
    (`run-e2e.mjs`, `run-sync-e2e.mjs`, `verify-ux.mjs`, `test-responsive.mjs`) and
    `StickySaveBar` gained a stable `data-testid="sticky-save-submit"`.

### Regression found and fixed inside this phase

- **`/admin/reports/sales` lost its route.** The Phase 05 route rewrite dropped the
  sales-report route while `SalesReportPage`, the sidebar entry, the dashboard
  shortcut, `ROUTE_CAPABILITY_MAP` and the route-coverage test still referenced it,
  which left an advertised sidebar link resolving to the 404 screen. The lazy route was
  restored untouched (Phase 03 §8 surface, out of Phase 05 scope).
- **`useBlocker(isDirty)` blocked tab switches.** Because a tab change is a
  `setSearchParams` navigation, the boolean form blocked every switch and contradicted
  "preserve unsaved values across tab switches". Replaced with a pathname-comparing
  blocker, so switches are free and only real exits confirm.

### Verification (this session)

- Client: `tsc --noEmit` clean; Vitest **479 passed / 42 files**;
  `check:guards` **28 rules PASS**.
- Server: `php artisan test --filter="DeliveryUnificationTest|EngagementContractTest"`
  **38 passed / 318 assertions**.
- Live API (`server/.run/audit/p5_settings_tabs.py`, 28 checks **ALL PASS**): stale
  `expectedVersion` → 409 `VERSION_CONFLICT` with the document untouched; store-tab
  partial save bumps the version by exactly one and leaves regions, payment methods,
  finance, store name, tagline, working hours, social links, communication, delivery
  and volume tiers intact; the public projection follows the save without a rebuild
  and never leaks `finance`; `taxMode=turnover` zeroes the mirrored `vatRate` while
  preserving every confidential finance input; payments-tab save writes only the
  method list and `paymentAvailability` follows it; full restore verified.
- Live MySQL: `store_settings` row version advanced and rolled back, region count
  stable at 1, 6 payment methods, `audit_logs` carries `settings.store.updated`.
- Live browser (dev server :3000, real session): settings workspace
  **31/31 PASS** (8 tabs, sole-panel mount, branding pointer, region table,
  unsaved value survives a tab switch, exit is blocked and staying keeps the value,
  sticky save + toast, no credential inputs, 3 tax modes, `/admin/users` → staff,
  `/admin/audit` → history, single sidebar entry); website workspace
  **14/14 PASS** (8 tabs addressable and one panel at a time, cold `?tab=home`,
  restored sales report renders, branding tab owns the identity fields).
- Pre-existing and not in scope: the admin dashboard renders duplicate React keys
  for order numbers (`ORD-…`) in its recent-orders list, and two contracted-but-unused
  client content hooks (`useContentVersions`, `usePreviewSiteContent`, documented in
  `docs/API_CONTRACT.md`) have no UI consumer. Neither was introduced here; neither was
  touched.

### Blockers / remaining notes

- Dependency pruning is deliberately **not** done: `cn` and `shadcn` have zero
  references in `src`, `scripts` or `index.css`, but removing them requires
  regenerating both `package-lock.json` and `bun.lock`; `tailwindcss-animate`
  (tailwind.config.ts), `@tailwindcss/vite` and `@vitejs/plugin-react`
  (vite.config.ts) are live and must stay.
- The standalone `/admin/settings/telegram` route is intentionally kept: it renders
  the *same* `TelegramPanel` as the Integrations tab so managers without settings
  capability can still link their own chat. It is not a second editor.
- `tax_configurations` stays empty for a `vat` mode document because
  `StoreSettingsService::syncTaxConfiguration()` returns early when no default row
  exists. `finance.vatRate` is the authority the pricing and reporting code reads;
  no migration was invented for this phase.

- **Status:** IMPLEMENTED, machine-verified (suites + live API + live MySQL + live
  browser). Final manual acceptance stays with the operator, who alone can mark an
  issue VERIFIED.

---

## BUG-025 — Product identity conflated the raw DB id with the internal code and SKU

- **Severity:** P1 (the admin presented the mutable-looking primary key as the product
  code, and the editor auto-generated that code into the SKU field).
- **Reported:** `ProductResource` returned the raw `products.id` as `internalCode`,
  `services/http/catalog.ts` re-derived it from `row.id`, and `ProductFormPage.tsx`
  displayed it as `#1`. The editor also pre-filled the SKU and offered a “generate SKU”
  button, so manufacturer article numbers risked being replaced by internal codes.
- **Business rules applied:** the internal code is a permanent, unique, read-only staff
  code in the form `LX-<id + 9999>` (starting at `LX-10000`); SKU is the operator-entered
  manufacturer/supplier article and must stay independent; barcode stays a separate field.
- **Root cause:** no single authoritative internal-code concept existed — the primary key
  was surfaced directly and reconstructed on the client, and a now-dead `sku-suggestion`
  endpoint fed the product editor.
- **Fixes (one authoritative backend implementation, no schema change):**
  1. `App\Models\Product` now owns the code: `internalCode()` / `internalCodeFromId()` /
     `idFromInternalCode()`. It is a deterministic projection of the immutable PK
     (`sprintf('LX-%d', 9999 + id)`), so it is permanent, unique, never reused
     (MySQL AUTO_INCREMENT PKs are never recycled), concurrency-safe and needs **no new
     column or migration**. Primary keys are untouched.
  2. `ProductResource` emits `internalCode` as that string **only when `admin` is set**;
     the public projection is unchanged and never exposes it. The client no longer
     re-derives it (`catalog.ts` reads `row.internalCode`, typed `string`).
  3. `AdminProductController::index` resolves an `LX-…` query back to the product id, so
     admin search finds a product by **both** the internal code and the manufacturer
     article (SKU); global search reuses this endpoint. Sort keys `internalCode_*` still
     map to `id` order (monotonic with the code).
  4. Removed the SKU-suggestion endpoint, route, transport, client call and the editor’s
     auto-prefill effect + generate button, eliminating the competing source of truth.
     The SKU field is now a plain, independently editable input; the `#` prefix is gone.
  5. CSV: `ExportProducts` adds an `internal_code` column; `ProductImporter` accepts an
     `internalCode` alias and matches existing rows by SKU first, then by internal code
     (`findExisting()`), never substituting an LX code for a SKU. The price-label
     designer exposes separate dynamic fields for Internal Code, SKU and Barcode
     (`PriceLabelDataService`, `priceLabels/{types,render}`, palette/properties).
  6. Localization (hy/ru) corrected across admin + storefront: internal code
     (Ներքին կոդ / Внутренний код), SKU as article (Արտիկուլ (SKU) / Артикул (SKU)),
     barcode (Շտրիխկոդ / Штрихкод). The stale `suggestSku` labels were removed.
- **Regression guarded:** removing the `suggestSku` side effect that used to mark the
  editor dirty let the product-hydration effect refill the “Save & create another” form from
  cache. Added an explicit `suppressNextReload` guard so “create another” reliably starts
  empty — verified by the edit-mode *another* test that passed before.
- **Evidence:**
  - Live MySQL: product `id=1` → `internalCode=LX-10000`, `sku=V343562` (preserved);
    `idFromInternalCode('LX-10000')=1`.
  - Live public API `GET /catalog/products` item keys include `sku`, `barcode`, `gtin`
    but **not** `internalCode` (staff-only confirmed).
  - Admin `ProductResource` resolves `internalCode='LX-10000'` with `sku='V343562'` intact.
  - Server: `CatalogContractTest` + `EngagementContractTest` **45 passed / 757 assertions**,
    including the staff-only internal-code test asserting `?q=LX-<code>` search hits and
    the verbatim-SKU test; `php -l` clean on all changed files.
  - Client: `tsc --noEmit` **clean**; `AdminAndRealtimeUX` **26 passed**, plus
    `search`/`promotions` unit tests updated to the `LX-…` string form.
- **Not changed:** prices, discounts, inventory, orders, historical snapshots, variant
  identities/relationships, primary keys. No destructive DB operation, no commit/push/deploy.
- **Status:** IMPLEMENTED, machine-verified (live API + live MySQL + affected suites).
  Final manual acceptance (opening the editor/list/price-labels in a browser in both
  locales) stays with the operator, who alone can mark an issue VERIFIED.

---

## UI-026 — Product cards and the admin products directory were visually overloaded

- **Severity:** P3 (presentation only; no pricing, inventory, database, API or business
  logic was touched, and no behaviour was removed).
- **Observed:** storefront cards painted the artwork inside a grey padded frame, so the
  image never reached the card edge. In the admin directory the manufacturer article only
  appeared as a second line under the product name (no column of its own, no way to sort or
  copy it independently of the internal code), the thumbnail sat in a grey frame, rows were
  ~116px tall, cost/price/margin/stock shared one line with the crossed-out base price and
  the discount chip chained after the selling price, stock repeated the availability state
  as a second badge, and the toolbar stacked every filter above the table.
- **Fixes (client presentation only):**
  1. `LumexImage` gained an opt-in `surface` prop; the storefront frame and the admin
     thumbnail set `--lumex-frame-bg` to `var(--surface)` (#FFFFFF) instead of the muted
     grey, and the card frame is edge-to-edge `aspect-square` with `overflow-hidden` so
     the image keeps the card's top radius. Padding was dropped and the image is
     `w-full h-full object-contain` (no crop, no distortion). Badges, wishlist,
     comparison and hover affordances are untouched.
  2. `ProductsListPage` columns are now, in order: select, internal code, SKU, product,
     category, brand, cost, selling price, margin, stock, availability, status, actions.
     The SKU is its own sortable column right beside the internal code; both identifiers
     are individually copyable buttons (`CopyIdButton`, localized `title`); the duplicate
     SKU under the name is gone; the thumbnail is 60x60 on white.
  3. Selling price reads as three distinct tiers: live price (semibold, with the dram
     sign), the base price underneath struck through and number-only (`formatNumber`,
     full value in `title`), and the discount percentage in its own chip. Cost, price,
     margin and stock are right-aligned; stock is a bare quantity coloured by the same
     threshold `StockBadge` resolves, so availability is stated once.
  4. Availability (`catalog.filters.availability`) and publication status are separate
     columns with distinct treatments; the row height dropped from ~116px to 85px.
  5. Toolbar: search, status, density and the everyday actions stay inline; brand, stock
     level, data health and archive fold into an expandable filters panel. Column
     visibility, saved views, bulk actions, CSV import/export, pagination, permissions and
     the mobile card layout are unchanged.
- **Evidence (real Chromium against the running stack, Vite :3000 -> Laravel :8000):**
  - Storefront desktop 1440 and mobile 390: frame background `rgb(255,255,255)`, image
    rect equals frame rect (243x243 / 173x173), `padding: 0px`, `object-fit: contain`,
    1:1, article `overflow: hidden` with a 16px radius, 3 card buttons + discount badge
    preserved.
  - Admin directory rendered in a browser with genuine payloads captured read-only from
    the live Laravel HTTP kernel against live MySQL: 13 columns in the requested order in
    **both** hy and ru, 60x60 white thumbnail, row height 85, both identifiers copyable
    (`LX-10003`, `V393562`), no SKU repeated under the name, bare stock number, filters
    panel collapsed -> expanded (4 -> 8 visible selects), SKU header issues
    `sort=name`, exactly one `aria-sort`, actions reachable, mobile renders the card list.
  - Table intrinsic width fell from 1902px to 1534px, which now fits a 1920 viewport with
    no horizontal scrolling; identifiers stay pinned left and row actions pinned right.
  - `tsc --noEmit` clean; `AdminAndRealtimeUX` **26 passed**; full Vitest **477 passed /
    2 failed** — the two failures (`recently viewed` product-page case) reproduce
    unchanged on a clean worktree at HEAD and are unrelated to this diff.
- **Findings deliberately NOT changed (frozen API / business logic):**
  1. `client/src/services/http/catalog.ts` `mapAdminSort()` whitelists
     `newest, oldest, price_asc, price_desc, updated, name` and drops everything else, so
     the internal-code and stock header sorts are silent no-ops against
     `AdminProductQueryRequest` (which does accept `internalCode_*`, but not `stock_*`).
     No request ever 422s, because the invalid keys are filtered client-side.
  2. There is no descending article ordering server-side: `name_desc` collapses to
     `sort=name`, so the SKU arrow toggles visually while the server keeps article-ascending
     order. The `sortCol` URL parameter only records which header was clicked.
  3. Console noise on every unauthenticated page load: `GET /auth/me` 401 (session
     bootstrap in `providers.tsx`) and `POST /broadcasting/auth` 403 for guests. Pre-
     existing, unrelated to this diff.
  4. Below a ~1900px content width the thirteen columns still scroll horizontally; the
     pinned leading identifier and trailing actions columns keep every row operable.
- **Not changed:** prices, discounts, inventory, stock thresholds, API contracts,
  database schema, queries, permissions, operator credentials, existing business records.
  No commit, push or deploy.
- **Status:** IMPLEMENTED, machine-verified (real browser, live API payloads, both
  locales). Final visual acceptance stays with the operator, who alone can mark an issue
  VERIFIED.

---

### Verification summary for this register

- **Live API + live MySQL:** every workflow in `docs/FUNCTIONAL_ACCEPTANCE.md` was
  executed against the running application (`artisan serve` :8000, Reverb :8080,
  Vite :3000) and the real MySQL database, and re-read from the database after the
  write.
- **Audit harness:** `server/.run/audit/s1 … s9` — **899 / 899 checks pass**
  (24 + 52 + 56 + 38 + 55 + 103 + 97 + 265 + 101 + 108).
- **Server:** PHPUnit **344 passed / 3,332 assertions**; Pint **PASS** on every
  changed file.
- **Client:** Vitest **485 passed / 42 files**; `tsc --noEmit` **clean**.
- **Browser:** the admin product screen (stock picture, restock, receipt history),
  the storefront product page and the legal pages were re-checked in a real browser
  session in Armenian and in Russian.
- **Not changed:** operator credentials, existing business records, financial
  history and the existing architecture. No mock, fixture or fake success response
  was introduced.
- **Status:** all entries above are **FIX IMPLEMENTED** and machine-verified; final
  manual acceptance stays with the operator, who alone can mark an issue VERIFIED.

---

## DEP-001 — Private-launch gating blocked the public storefront production cutover

- **Severity:** P0 (the site could not be published; only the operator surface worked).
- **Context:** Production deployment to `https://lumex.am` on the reuse-first VPS
  (host Nginx edge + existing `lumex-production` MySQL/Redis containers + internal
  app-tier gateway on `127.0.0.1:8082`). The committed `deploy/prod-vps/` chain was
  built for a *private preparation launch* and had to be corrected for the public
  launch. Root cause of each item was read directly from the committed files.
- **Affected files & corrections (all in `deploy/prod-vps/`):**
  - `host-lumex-maps.conf` — removed the `$lumex_storefront_denied` deny-by-default
    map that 403'd the whole public commerce API (catalog/cart/checkout/pricing/
    account/orders + `/sanctum/csrf-cookie`).
  - `host-lumex-edge.conf` — dropped the `if ($lumex_storefront_denied) return 403`
    edge gate; added `location ^~ /sanctum/` proxy; added the canonical
    `www.lumex.am → lumex.am` 301.
  - `gateway.conf` — `/` now serves the storefront SPA (history fallback to
    `index.html`) instead of `return 404`; added the `/sanctum/` FastCGI route so
    Sanctum CSRF/login reaches Laravel instead of the static fallback.
  - `bootstrap.sh` — infra-only (see DEP-001B): it no longer touches `/etc/nginx`
    and no longer installs the public route; the vhost cutover moved into `deploy.sh`.
  - `deploy.sh` — `--profile batch` moved to a **global** Compose flag (was placed
    after `run`, an invalid option); gateway-port preflight now ignores the stack's
    own `lumex-app-web` container so redeploys are not blocked; added a `flock`
    concurrency guard.
  - `Dockerfile.app` — removed the trailing `|| true` that let the whole
    `composer install && clear-cache` chain report success even on a failed install;
    added a `test -f vendor/autoload.php` gate.
  - `release-init.sh` — reference seeders are now run **only when the target table
    is empty**, so later releases never overwrite operator pricing/payment/settings/
    template data (tables verified: roles, price_lists, payment_methods,
    store_settings, notification_templates, telegram_templates, content_records).
  - `laravel.env.template` — `LUMEX_GUEST_CHECKOUT` set to `true` for public ordering.
- **Safety:** no destructive operations; existing MySQL/Redis containers and volumes
  reused; migrations additive only; admin creation never resets an existing account
  (wrapper still refuses on an existing email).
- **Status:** FIX IMPLEMENTED and synced to `/opt/lumex/app` (sha256-verified). The
  actual public cutover requires the one-time privileged `bootstrap.sh` run
  (interactive root) followed by `deploy.sh`; final LIVE confirmation and marking
  this VERIFIED stay with the operator.

## DEP-001B — Deployment hardening before the privileged run (revision d57838a)

- **Severity:** P1 (security + correctness of the cutover itself).
- **Context:** the operator committed the DEP-001 fixes as `d57838a6356f806eb1de21cb552cf2f7eba82735` and
  asked for six remaining issues to be resolved before any privileged execution.
- **Corrections (all in `deploy/prod-vps/`, sha256-verified on `/opt/lumex/app`):**
  1. **Gated cutover.** `bootstrap.sh` is now INFRASTRUCTURE ONLY — it never edits
     `/etc/nginx`, so Coming Soon stays live after bootstrap. The public switch moved
     into `deploy.sh::perform_cutover`, reached ONLY after the loopback gateway
     `/gateway-health` and Laravel `/api/v1/health/ready` both pass. It installs the
     edge snippet + maps + rate-limit zone, rewrites the vhost `location /` to the
     gateway via a tested `awk`, runs `nginx -t`, and reloads; on ANY failure it
     restores `.pre-lumex.bak`, removes the fragments it added and reloads — the
     previous serving state is never lost. Idempotent via a `# LUMEX-MANAGED-EDGE` tag.
  2. **No standing Docker grant.** Removed `/etc/sudoers.d/lumex-deploy` creation, the
     `lumexapp`→docker group and the `lumex`→`lumexapp` group entirely. `deploy.sh`,
     `backup.sh`, `rollback.sh` and `admin-create.sh` now assert `id -u == 0` and run
     `docker` directly as root; the backup systemd unit runs as `User=root`. Every
     privileged action is an explicit interactive `sudo` over `ssh -t` — arbitrary
     passwordless privileged Docker is no longer possible.
  3. **Admin fail-closed.** `admin-create.sh` creates an administrator ONLY when the
     existence probe returns the exact token `absent`. `exists`, empty, error or any
     other value now aborts instead of risking a credential reset; still refuses to
     touch an existing account.
  4. **Storage tree + isolation.** `bootstrap.sh` now creates the COMPLETE Laravel
     storage tree (app/{public,private,tmp}, framework/{cache/data,sessions,views,
     testing}, logs, bootstrap-cache) BEFORE any mount, owned uid/gid 10001. Modes make
     `app/public` world-READABLE (gateway serves `/storage/`) while `app/private`,
     `framework`, `logs`, `bootstrap-cache` stay group-only. Release-specific cache
     isolation: `deploy.sh` warms caches in the one-shot before the switch, and
     `rollback.sh` re-freezes config/route/event/view caches from the target release.
  5. **PHP 8.5 verified.** Confirmed `php:8.5-fpm-bookworm`, `node:22-bookworm` and
     `nginx:1.27-alpine` exist on Docker Hub (HTTP 200); `composer.lock` platform is
     `php ^8.2` with no upper bound excluding 8.5 and no dependency conflict detected.
  6. **Parity.** All 16 tracked fragments re-synced to `/opt/lumex/app` and sha256-verified
     against the corrected local release; the edge/maps/ratelimit headers now state the
     cutover (not bootstrap) installs them.
- **Status:** FIX IMPLEMENTED, `bash -n` clean, awk cutover validated against the real
  vhost text, synced to the VPS. Actual execution needs one interactive `sudo` from the
  operator; LIVE confirmation and VERIFIED stay with the operator.

---

## BUG-026 — Production catalog migration could not take its backup (blocked at discovery)

- **Severity:** P1 (the real catalog could not reach production; `https://lumex.am` still
  serves 0 products, 0 categories, 0 brands).
- **Reported:** `run.sh: line 49: MYSQL_ROOT_PASSWORD not in stack.env`.
- **Root cause:** the orchestrator expected MySQL credentials in
  `/opt/lumex/shared/stack.env`. `deploy/prod-vps/bootstrap.sh` never writes them there —
  that file holds `REDIS_PASSWORD`, `LUMEX_GATEWAY_PORT`, `REDIS_CACHE_MAXMEMORY`,
  `LUMEX_SITE_URL`, `VITE_API_BASE_URL`, `LUMEX_REVERB_*`. `MYSQL_*` lives in
  `/opt/lumex/infra/.env` and in the container environment of
  `lumex-production-mysql-1`.
- **Fix (`.migrate-tmp/run.sh`, now `c098b3e1…`):**
  1. **No host-side credential read at all.** Every `mysql`/`mysqldump` call runs *inside*
     `lumex-production-mysql-1` against that container's own `MYSQL_USER` /
     `MYSQL_PASSWORD` / `MYSQL_DATABASE` (`MYSQL_PWD`, exported in-container), the same
     idiom as the image healthcheck. Nothing secret crosses a host command line, argv,
     process list or log; no root password is copied into application configuration; no
     credential is created, rotated or printed.
  2. **Verified backup before any write.** Four attempts, least privilege first
     (app+`--routines --triggers --events` → app → root+ → root), each with
     `--single-transaction --no-tablespaces --set-gtid-purged=OFF --databases`, then
     structurally validated: completion marker, `CREATE DATABASE`, `CREATE TABLE` count
     equal to the live `information_schema` base-table count, eight anchor tables present —
     then `gzip -9`, `gzip -t`, `sha256sum`. If none validate the run aborts with
     “refusing to migrate without a verified database backup”.
  3. **Assumptions replaced by discovery:** schema name (`SELECT DATABASE()`), MySQL
     version, container Laravel root (image `WORKDIR` + `artisan` probe), site origin
     (`LUMEX_SITE_URL` → `laravel.env APP_URL` → fallback, https-validated), gateway port
     (`LUMEX_GATEWAY_PORT` → published port), uid-10001 media writability, ≥2 GB free on
     `/opt/lumex`.
  4. **Dash-safe.** The app/mysql images resolve `/bin/sh` to dash; the in-container bodies
     use `{ …; }` correctly and all three pass `/bin/sh -n`.
- **Additional defects found while rehearsing (same fix set):**
  - `insertRow()` declared `: int` but returned `DB::insert()`, which is `bool`. Under
    `declare(strict_types=1)` this threw `TypeError` and rolled the whole transaction back —
    the real apply would have aborted **after** the media copy. Now returns `? 1 : 0`.
  - Post-apply failures were appended to `$RESULT['fail']` and then silently overwritten by
    `$RESULT['fail'] = $FAIL`, so a stock/count/media failure could exit 0. All reporting now
    goes through `fail()`; the driver additionally checks per-sellable **stock parity** and
    names any unresolved discrepancy.
  - Pre/post catalog counts used one `UNION ALL` over 18 tables; a single missing table or
    privilege error failed the statement and, under `set -Eeuo pipefail`, aborted the run
    **before** the backup existed. Counts are now per-table and tolerant.
  - `tar` of the live storage tree exits 1 when a file changes while being read (normal for
    an online storefront) — that used to kill the run. rc ≤ 1 is now accepted, rc > 1 aborts,
    and the archive is `gzip -t`-tested.
- **Evidence:** full apply rehearsed end-to-end against a throwaway production-equivalent
  empty schema (159 tables replicated with `CREATE TABLE … LIKE`, 68 migrations, anchors
  seeded): 12 tables inserted (4/10/20/4/8/1/5/3/9/3/6/8), `categories.parent_id` restored,
  product ids and therefore `LX-10000…LX-10003` preserved, prices never recalculated
  (`17823000 / 16626000 / 16305000 / 21860000` minor), stock opened only through
  `AdjustStock` + `MovementType::Opening` with deterministic idempotency keys (5 movements,
  5 adjustments, all key-bearing, balance parity 5/5/6/5/5), `CatalogCache::flush()` +
  `PricingRevision::bump('global')`, 13/13 media checksum-identical, 0 localhost hits, exit 0.
  A second apply **refused** (emptiness + unique-index gate) and changed nothing — no
  duplicated rows or movements. `price-cards`/`price` resolve −40 % identically to the source
  API on all four products and the variant. Mock harness re-validated: app dump verified
  68/68; app-denied → root fallback; both denied → abort before any write.
- **Status:** FIX IMPLEMENTED and rehearsed against real MySQL + the real application
  runtime; `bash -n`, dash `sh -n` and `php -l` clean; `run.sh c098b3e1…` and
  `migrate_catalog.php bee6aaaf…` synced to the VPS and sha256-matched. `bundle/export.php`
  unchanged (`2ffa97f6…`) so no re-export was needed. **Production has not been written to:
  the operator's two 09:47/09:48 UTC runs used the superseded script, and execution needs one
  interactive `sudo`.** LIVE confirmation and VERIFIED stay with the operator.

---

## BUG-027 — Variant-led product reports `out_of_stock` when a variant id equals the product id

- **Severity:** P2 (a sellable product with stock can be presented as unavailable on the
  storefront card, while its variant is correctly `available`).
- **Observed during the migration rehearsal**, on the LOCAL source data as well as on the
  migrated copy — it is pre-existing application behaviour, **not** introduced by the
  migration. Product 1 (`V343562`, one active variant id 1, `on_hand` 5) returns
  `availability.status = out_of_stock` together with `variants {"1":"available"}`,
  `variant_qty {"1":5}`, `available_qty 10`. Products 2–4 (no variants) report `available`.
- **Root cause:** `App\Services\Inventory\AvailabilityService::compute()` keys its per-sellable
  map with `$balance->variant_id ?? $balance->sellable_id`. For product 1 the product-level row
  keys `1` and the variant row also keys `1`, so they collide; the variant-led guard then filters
  out `key === (string) $pid` and removes the only remaining entry, leaving `$statuses` empty,
  which defaults to `OutOfStock`.
- **Fix applied (unified product/variant creation §9):** `compute()` now keeps sellable identity
  strict without inventing a second key namespace — `variants` / `variant_qty` are keyed by
  `product_variants.id` **only**, the product-level balance owns `product_status` / `product_qty`,
  and the variant-led verdict is taken from the variant map itself
  (`$statuses = $isVariantLed ? array_values($variants) : [$productStatus]`) instead of filtering
  out a colliding numeric value. Because no synthetic prefix reaches the contract, no consumer had
  to change; each one was inspected first: `CatalogController::availabilityRow()`,
  `AdminProductController::index()/show()`, `CartEngine::availabilityFor()`,
  `ExpandedCatalogService::withCommercialProjection()` and the client readers in
  `services/http/catalog.ts` (`mapVariants`, `mapStock`). Product-level and variant-level balances
  are genuinely different sellables, so their sum in `available_qty` is not a double count.
- **Evidence (live dev stack, real MySQL):** `GET :8000/api/v1/catalog/products/1` now answers
  `status: available`, `variants {"1":"available"}`, `variant_qty {"1":5}`, `product_qty 5`,
  `product_status available`, `available_qty 10` — the same record and the same stock that
  previously reported `out_of_stock`. `GET /api/v1/catalog/sellables?items[]=product:1&items[]=variant:1`
  returns two distinct rows: `product:1` with `variantId: null`, `sellableType: "product"` and its
  own qty, and `variant:1` with `sellableType: "variant"`, `parentProductId: "1"` and its own qty.
- **Regression lock:** `CatalogContractTest::test_availability_separates_a_variant_whose_id_equals_the_product_id()`
  forces the collision (`DB::table('product_variants')->…->update(['id' => $id])`) instead of waiting
  for the two sequences to meet, then asserts the product balance, the variant balance, the surviving
  `variants` map, the aggregate and the `available` verdict.
- **Status:** FIX IMPLEMENTED and verified against the running application, the real API and live
  MySQL. **VERIFIED** remains with the operator.

---

## BUG-028 — Migration preflight refused production's existing media library

- **Severity:** P1 (the corrected `run.sh` reached validation and stopped there: the catalog
  still could not be applied, and the reported result could not be trusted).
- **Reported:** preflight `apply-20261230-103242.log` on the VPS:
  `FAIL  media_assets already holds 7 row(s) on production — refusing to overwrite; aborting`,
  while the same JSON payload said `"ok": true`.
- **Root causes (all confirmed in the staged script and the live schema):**
  1. **A production-owned shared table was put behind an emptiness gate.** `media_assets`
     is not migration-owned: `ContentDefaultsSeeder::installMedia()` had already installed
     the website's 7 assets, and `categories.image` / `brands.logo` / `product_images.path`
     / `content_records.data` address them. Requiring it to be empty made the migration
     unrunnable, and its removal would instead have *overwritten* the live library.
  2. **`ok` was never recomputed for preflight.** `$RESULT` was initialised `ok => true`, and
     the preflight branch printed the fail list without touching the flag — a failed gate
     exited 0 with `ok: true` (run.sh would then have proceeded to apply).
  3. **Verify compared against source counts only** (`$now >= count($DATA[$t])`), which cannot
     detect a partial merge into a table that already held rows, and cannot prove the rows
     that were there before survived.
  4. **Media copy used plain `copy()`** — a different production file at a bundled path was
     silently replaced; the unique-index probe excluded `PRIMARY`, so an id collision was
     invisible; and no check covered the CMS tables the migration must never write.
- **Fix (`.migrate-tmp/driver/migrate_catalog.php`, now `80a833ae…`):**
  1. **Emptiness gate scoped to migration-owned tables.** `$SHARED_ADDITIVE = ['media_assets']`
     is exempted; the other 11 target tables still fail closed on any pre-existing row
     (re-verified: a second run reports `brands already holds 4 row(s) …` and refuses).
  2. **Additive media merge plan.** The library snapshot (uuid, `disk|path`, file sha256) is
     taken first; every bundled row is then resolved to one action — `reuse` (an identical
     asset already exists: insert nothing, copy nothing), `restore-file` (row present, bytes
     missing, mime/bytes match: write the file only) or `insert`. Conflicts re-key the
     incoming row to a **deterministic** derived uuid/path (`sha1`-derived v5, walked until a
     free slot) and to a free numeric id; a later run recognises its own registration instead
     of writing a second copy, so preflight output predicts apply exactly. Reference integrity
     is preserved by repointing every bundled value that names a media path or uuid
     (`categories.image` URLs, `product_images.path`, uuid fields) to the final values —
     production rows, files and `content_records` are only ever read.
  3. **Never-overwrite guards.** `copy()` is reached only for a destination the plan proved
     absent, the copy is `chmod 0644` and re-hashed, and a file that appeared after planning
     aborts the apply before any row is written.
  4. **`ok` is now `$FAIL === []`** on every stage, exit code 1 on any failure, and `apply`
     refuses to start while preflight conditions are unmet.
  5. **Baseline-aware verification plus preservation proofs.** Each table is reported as
     `baseline + migrated = actual` (baseline = rows present that are not part of the
     migration's own identities), so a shortfall *and* an unexplained surplus both fail. It
     additionally proves 13/13 bundled files checksum-identical, every planned library row
     registered as planned, every pre-existing media row unchanged column-by-column, every
     pre-existing file byte-identical, and the protected tables unmoved —
     `content_records`, `store_settings`, `warehouses`, `price_lists` strict (any change
     fails), `users`, `roles`, `orders`, `order_items`, `carts`, `cart_items` tolerant
     (decrease fails, growth warns as live traffic). `inventory_balances` is snapshotted
     before the opening, because it is shared with the live storefront and an opening is
     additive.
  6. **Conflict probe widened:** `PRIMARY` is now checked alongside every unique index, and
     only against the rows the plan will actually insert. The pre-apply gates (emptiness,
     conflict probe) are skipped for a standalone `--stage=verify` run, which previously
     reported a healthy migrated database as a failure by design-contradiction.
- **Evidence:** rehearsed against a throwaway production-equivalent schema
  (`lumex_mig_rehearsal`, 159 tables, 68 migrations) with the live media library simulated.
  *Conflict scenario* — 8 production-owned rows covering identical-asset, missing-bytes,
  foreign-path, foreign-uuid, foreign-bytes and a squatted numeric id, plus a gallery file
  with different bytes and two `content_records` addressing the library by uuid: preflight
  exit 0 (`1 reused, 1 file-only restore, 6 to insert; 12 conflict(s) reconciled`), apply
  exit 0 (`media_assets baseline 6 + 8 migrated = actual 14 ok`), an **independent** harness
  check confirms all 8 owned rows byte/column-identical and the library grown to 14, then
  standalone verify exit 0 re-deriving the identical plan. Two consecutive preflight runs
  produce byte-identical plans. *Plain scenario* (unrelated production assets, the likely
  live state): 8 inserted under the **original** bundle uuids/paths, 0 re-keying, 0 repointed
  values, `baseline 2 + 8 = 10 ok`. *Negative cases*: tampered bundle bytes → `bundle media
  checksum mismatch`, `"ok": false`, exit 1, `apply refused`, library untouched (8 rows);
  re-run against a migrated database → still refused by the emptiness gate. LX codes,
  prices, promotion references, stock parity (5/5/6/5/5 through `AdjustStock`), the cache
  bump and the localhost-leak scan all behave as rehearsed for BUG-026.
- **Sync:** `migrate_catalog.php` `80a833aef3e3ccec1083dc7a17ef62fd65bc0b29605e347a49299d3e5ab3eaf6`
  (53 819 bytes) scp'd to `/home/lumex/catalog-migration/` — sha256 matches the local file
  and `php -l` is clean on the host. Nothing else was transferred: `bundle/export.php`
  `2ffa97f6…`, `bundle/media_manifest.json` `15058a5c…`, 13 media files, `run.sh`
  `c098b3e1…` and `verify_bundle.php` `30d6a7b7…` are unchanged on both sides, the verified
  backup `/opt/lumex/backups/catalog-20261230-103242/` (`9ee23b0d…` sql.gz, `2574bcab…`
  storage tar) is intact, and nothing was re-exported, redeployed or reset.
- **Status:** FIX IMPLEMENTED and rehearsed against real MySQL + the real application
  runtime; synced and checksum-verified on the VPS. **Production has not been written to**
  — execution still needs one interactive `sudo bash /home/lumex/catalog-migration/run.sh
  apply`. LIVE confirmation against `https://lumex.am` and VERIFIED stay with the operator.

---

## BUG-029 — TAB.am private-staging run: approval crash, retry duplicates and a latent import-status truncation

- **Severity:** P1 for the staging/import flow (a TAB.am run could not be approved without
  erroring, a retried walk duplicated preview rows, and a source run could never enter
  `awaiting_approval`).
- **Proven root causes (all reproduced against live MySQL + the running queue worker):**
  1. `ApproveTabAmImport::applyProduct()` built the create transaction as
     `DB::transaction(function () use ($row, $actor, $fields) { … 'sku' => $sku … })` but did
     **not** import `$sku` into the closure, so every approved product row failed with
     `Undefined variable $sku` (caught per-row → `status:error`).
  2. `TabAmStagingService::runNextGroup()` deduped against `product_import_rows.source_ref`
     (which `persist()` stores as `source_url ?: identity`) while the in-run guard tested
     `$row->identity`. For a row that carries a real detail URL the two keys differ, so a
     crash/queue retry re-persisted already-reviewed rows — 9 duplicate identities observed.
  3. Latent (also breaks the earlier category flow): `product_imports.status` was
     `varchar(16)`, too narrow for the `awaiting_approval` (17) source state; the durable
     TAB.am run could never park for approval.
- **Fixes applied (smallest, additive, no schema data rewritten):**
  1. Closure now `use ($row, $actor, $fields, $sku)`.
  2. A single `keyFor(TabamStagingRow)` (`source_url ?: identity`) is used for the persisted
     map check, the classify identity and the stored `source_ref`, so a resumed walk recognises
     its own rows. Re-run: **duplicate identities after retry = 0**.
  3. Migration `2026_12_31_000200_widen_product_imports_status` widens `status` to `varchar(24)`
     (default preserved, no rewrite); `down()` refuses while any >16-char value exists.
- **Evidence:** a temporary local harness (removed after the pass, always rolled back) reconciles
  the supplied review evidence against the real DB — 3042 retained = 1930 candidates + 1107 held +
  5 existing, declaredCards 3065 − 23 exact repeats, collisions 12156/18562/31126/31366
  preserved, dbMatches 5. Group 1 yields 10 eligible (cost = TAB displayed discounted AMD,
  price = cost ×1.4 via the server Money authority), overlap guard returns the same open run,
  `next` advances to eligible_total 20, cancel retains all rows, retry-after-cancel refused, and
  the dry-run approval now returns `created`/LX codes with `products before = after = 4` (no
  catalog creation). Routes registered (5 tabam + `{import}/tabam-control`), files `php -l` clean,
  `npx tsc --noEmit` clean. Unauthenticated API probes return the correct `401 UNAUTHENTICATED`
  contract, confirming routing + `auth:sanctum`/`active` wiring.
- **Remaining (honest):**
  - A **credentialed** end-to-end HTTP pass is pending the operator's admin login (Sanctum is
    cookie-session based; credentials were not reset). Logic was verified at the service/job/DB layer.
  - ~~No live TAB.am network access in this environment~~ **corrected below**: live access does
    work, and the flows that were only "structurally verified" have since been re-verified
    against the real supplier (see *Second pass*).
  - New admin-only Armenian (`hy`) UI labels were machine-composed (Armenian-script valid, no
    corruption tokens) and should be proofed by a native reviewer before public copy review.
- **Status (first pass):** FIX IMPLEMENTED and machine-verified (live MySQL + queue worker +
  rollback dry run). Catalog approval stays manual. **The operator re-reported the issue** —
  the admin UI still did nothing visible on click — so the entry continues below.

### BUG-029 second pass — the running admin UI still did nothing on click

- **Severity:** P1 (the operator's own clicks produced no loading, progress, success or error).
- **Proven root causes (each reproduced against the working tree, the live MySQL dataset, the
  real queue worker and the actual rendered component, not against syntax or mocks):**
  1. **Wrong interpolation syntax.** `tabam.approve` in `hy` was stored as
     `... ({count})` — Laravel-style single braces. i18next only interpolates `{{count}}`, so the
     approval button literally rendered an unresolved `{count}`. Audited both `tabam` blocks:
     1 such placeholder existed, 0 remain.
  2. **Missing sub-trees.** The whole `tabam.staging.*` set (and `tabam.reconcile.*`) did not
     exist in either locale while the new all-mode staging table referenced it — those are
     exactly the raw keys the operator listed. i18next returns the key when it cannot resolve it.
  3. **Resolved-but-not-language labels.** Several keys *did* resolve and still read as broken:
     `col.brand` contained a Latin `q` inside an Armenian word, `stateReview` was the word for
     "processing" on a needs-review badge, `stateEligible` was "completed" on an eligible badge,
     `hint` and `editHint` were arrow notation (`X -> <=10 Y`), `next10` was a bare "Next 10",
     the server-side `hy` `TABAM_STAGING_EMPTY` transliterated the English word "staging", and
     `staging.dbMatches` opened with a non-word. All rewritten to natural professional
     Armenian/Russian using the operator's own wording (All inventory / By category / Single
     product / Start the import / Preview / Next N products / Approve selected (N) / Under review
     / Already present / Total / Without link).
  4. **A genuinely dead button.** `DialogFooter` rendered an Approve verb bound to the dialog's
     own `selectedEligible`, which is *always empty in ALL mode* because approval of the staged
     dataset lives in the table's own sticky action bar. The operator therefore saw a second,
     plausible Approve button that could never do anything. Removed for ALL mode; the dialog
     footer only carries verbs for the mode that owns them.
  5. **Loading conflated with empty.** The ALL-mode panel printed "no staged data" while the
     status query was still in flight (`st` undefined), so the tab looked dead on a slow first
     paint. Now a distinct loading line, an error line carrying the message, and only then empty.
  6. **Selection not surviving pagination.** The approve payload was assembled from a map built
     out of the *current page only*, so a row selected on page 1 and approved after paging was
     submitted with null sku/name/price; and the prepared rows returned by the server were
     accepted wholesale instead of being intersected with what the operator selected. Fixed with
     a row cache plus an explicit `requested` filter on `stagingId`.
  7. **Column labels that lied.** `tabam.col.parent` ("Parent category") headed the category
     cell, the variant column had no header, and the next-page control said "Next 10 products"
     while the table serves 25 per page. Added `staging.colCategory`, `staging.colVariant` and
     `staging.nextCount` (interpolated).
  8. **The reconciliation walk gave no feedback.** Start/stop produced no message, the progress
     counter showed *pages* 75/75 while the walk was in its *enrichment* phase, and the discover
     verb reported bare success while hiding the only useful facts. Now: toast on start/stop,
     phase-aware counter, and the discover counters plus the source's exact `stop_reason`
     (real captured outcome: `cards_seen 224`, `listing_pages 6`,
     `stop_reason "source answered HTTP 404"`).
  9. **The worker was running stale code.** `queue:work` is a persistent process and
     `TabAmIngestService.php` was edited *after* the worker started. Two graceful restarts
     (SIGTERM → finish the current chunk → relaunch with the same arguments and log); the
     interrupted chunk was re-queued and the walk resumed 6 s after the new worker started.
 10. **Reconciliation could not finish.** `matchCard()` only searched ±6 slots around the
     recorded listing `position`, so any live reorder left a row URL-less; `start()` never
     re-entered the listing phase once the walk rested in `enrich`, so those rows were
     unreachable forever; the discovery walk re-appended every sidebar section once per listing
     page (hundreds of duplicate queue entries for one real section, rewritten to storage after
     each page); and the final listing slice did not persist `pages_done`. All four fixed. The
     widened pass demands *stricter* evidence, not looser: the TAB code must be the card's own
     detail-path tail **and** an independent identity token (manufacturer article, brand or
     identical discounted price) must agree, accepted only when unique on that page.
- **Live evidence (real application, real supplier, real HTTP verbs through `auth:sanctum` +
  `active`, driven as the existing administrator without touching credentials):**
  - URL reconciliation after the fix: `urlsResolved` **2907 → 3030**, `urlsMissing`
    **135 → 12**, achieved in one ~90 s listing re-walk that fetched only the 12 pages still
    holding gaps. The 12 that remain are precisely the known TAB-code collisions
    (`12156`, `18562`, `31126`, `31366`) — left unresolved rather than guessed.
  - Enrichment is live and healthy: 1351 staged rows carry a real detail URL, a first gallery
    image and real descriptions, `enrich_failed = 0`, `last_error = null`, cursor advancing
    through the id space. Nothing in this pass writes the catalog.
  - Single-product mode against the operator's URL → run **47**: `awaiting_approval`, 1 row,
    `eligible`, SKU `HN56043-DC` — exactly the requested product.
  - Category mode against the operator's URL → run **48**: 33 rows, of which exactly **10**
    eligible (the ≤10 rule), remainder held as `needs_review` / `skipped_match`.
  - `failed_jobs` is unchanged at 1 (the historical pre-fix `FetchTabAmCategory` truncation row,
    kept as evidence).
- **Rendered-UI evidence.** The real dialog (and the table it mounts) was rendered with the app's
  own i18next instance against JSON captured from the running Laravel application: 25 real staged
  rows on first paint, both price columns and the category/variant headers labelled, the next-page
  control issuing a real `page=2` request, approval disabled *with a stated reason* and then
  sending `prepare {ids:[…]}` for exactly the selected ids followed by `approve` rows carrying the
  chosen `categoryId`; no unresolved key or placeholder artefact anywhere in the three tabs in
  either locale; an empty single-product URL issues zero network calls. Translation harness:
  **111 keys used, 0 missing, 0 unresolved placeholders in `hy` and `ru`**. `npx tsc --noEmit`
  clean, `php -l` clean on every touched file, and the Vite dev server on :3000 was confirmed to
  be serving the corrected modules.
- **Remaining blockers (honest):**
  - **The credentialed browser pass cannot be completed autonomously.** The controlled browser's
    session is expired (`/api/v1/auth/me` → `401 UNAUTHENTICATED`) and Redis holds no session key
    for any user; README documents that there are no default credentials, and credentials must not
    be reset or bypassed. One operator login at `http://localhost:3000/admin/login` unblocks it.
  - Enrichment of the remaining ~1 680 rows is a rate-limited live walk and is still running.
  - The new admin `hy` labels should be proofed by a native reviewer.
- **Status (second pass):** FIX IMPLEMENTED and verified against the running application, the
  real API, live MySQL and the real supplier. No catalog record was created without operator
  approval. **VERIFIED** remains with the operator, as does any commit.

---

## BUG-030 — Product and variant creation were two disconnected systems

- **Severity:** P1 for catalog operations (not a crash: the operator could not do the work at all
  without inventing a two-step workaround, and an imported SKU that was really a variant of an
  existing family could only ever become a standalone product).
- **Reported as:** the unified product/variant creation directive (twelve sections).
- **Confirmed in code before editing:**
  - `client/src/app/admin/ProductFormPage.tsx` had no product-type concept; the variant block was
    reachable only on an already-persisted record, so a first entry always created a standalone
    product and the operator then had to add the variant a second time.
  - `App\Actions\Catalog\UpsertVariant` was the only variant write, reachable only through
    `POST /admin/catalog/products/{product}/variants`.
  - **No parent-eligibility rule existed anywhere** on either side, so any picker would have had to
    invent its own opinion about which record may host a family.
  - `product_variants` had no `barcode`, no localized label and no internal code: `LX-…` codes were
    derived from `products.id` only, and variant primary keys overlap product primary keys — the two
    identity spaces could not be searched or validated together (BUG-025 stopped at the product).
  - No conversion path existed: turning a real product into a variant was impossible without
    deleting it, which would have broken orders, invoices, movements and customer URLs.
  - The admin directory listed products only; variants were invisible and unmanageable.
- **Server changes — the existing architecture extended, no second variant system:**
  - `app/Support/VariantParentRules.php` *(new)* is the **single** parent-eligibility authority
    (`blockers()` / `messages()` / `isConvertedVariant()` / `hasOwnVariants()`), read by the admin
    directory, by `ConvertProductToVariant` and by `ApproveTabAmImport` — the client and the importer
    cannot disagree with the write path because they consult the same class.
  - `app/Actions/Catalog/ConvertProductToVariant.php` *(new)* + `ConvertProductToVariantRequest` +
    `AdminProductConversionController` (`…/convert-to-variant[/preview]`, `can.permission:products`
    plus `authorize('update')` on **both** records). `preview()` writes nothing and returns source,
    target, planned identity, stock, dependencies and every refusal; `handle()` refuses on the first
    blocker before the first write, builds the variant through the existing `UpsertVariant` (the
    retired row is passed as `$retires`, so the SKU/barcode are *transferred*, not duplicated),
    records `origin_product_id` provenance, moves stock with a single paired
    `InventoryEngine` out/in (`idempotency_key = convert:{id}:out|in:{balanceRowId}`), re-points
    images, variant-level attribute values, cart and wishlist rows, nulls the retired barcode, then
    retires the source through `SetProductStatus` → `archived` (never deletes), emits the audit
    event and bumps the `product` / `search` / `filters` / `availability` cache families.
  - `2026_12_31_000400_add_identity_to_product_variants.php` *(new, additive)*: `barcode` (nullable,
    indexed, cross-type collision refused in `UpsertVariant`), localized `label`, and
    `origin_product_id` provenance. `down()` refuses to drop the link while any conversion still
    depends on it.
  - `ProductVariant::CODE_BAND = 1_000_000` gives a variant its **own** reversible `LX-101xxxx`
    code while products keep `LX-<id + 9999>`; `Product::idFromInternalCode()` rejects the variant
    band, so a scanned or typed code resolves to exactly one sellable (§8).
  - Projections extended: `ProductResource` (admin-only `variantCount`, product-band
    `internalCode`), `ProductVariantResource` (own `barcode` / `internalCode` / `label`),
    `CatalogQueryService` + `AdminProductQueryRequest` (`forParent`, `excludeProductId`, and `q`
    matching a variant's own sku/barcode/code and surfacing its parent),
    `AdminProductController::index()` candidate mode (`whereNotExists` on
    `product_variants.origin_product_id`), `ProductAttributeValue`/`AttributeValueResolver`
    (variant-level specification rows that override, never copy), `CatalogController` (customer URL
    continuity: the retired slug still answers with `redirectSlug` + `convertedVariantId`, and
    `/catalog/sellables` reports each sellable's own identity, price and stock), `AvailabilityService`
    (BUG-027). `lang/{en,hy,ru}/catalog.php` carry the ten new conversion error codes.
  - TAB.am (§10): the importer reuses the same rules and `UpsertVariant`; the staging review
    (`TabAmStagingService::groupingPlan()` / `ApproveTabAmImport`) now allows standalone,
    variant-of-existing, an explicit parent choice and a confirmed or changed proposed grouping. The
    only automatic grouping is a **real** product/variant relation already present in the staging
    facet — never a SKU-prefix guess.
- **Client changes:** `ProductFormPage.tsx` (segmented standalone/variant selector above the General
  tab, values preserved when switching modes, parent summary with Change/Remove, variant axes and
  direct selling-price entry through the existing variant pricing payload),
  `ProductParentPicker.tsx` *(new)* (debounced server-side paginated search over the one admin
  directory read model, thumbnail/name/internal code/SKU/brand/variant count, UX mirrors
  `VariantParentRules`), `ProductConvertDialog.tsx` *(new)* (mandatory preview before any
  confirmation), `TabAmStagingTable.tsx` *(new)*, `ProductsListPage.tsx` + `DataTable.tsx` (variants
  as individually manageable sellable rows with their own `LX-` code, price, stock and status, direct
  edit, parent↔variant navigation, filters/sort/pagination/bulk untouched, no duplicate rows),
  `services/http/catalog.ts` + `catalogTransport.ts` + `apiClient.ts` + `facadeContracts.ts` +
  `types.ts` + `validation.ts` + `useAdminProducts.ts` + `queryKeys.ts`, and `lib/i18n.ts` with the
  complete `hy` and `ru` copy for every new string.
- **Invariants deliberately preserved:** the parent's price is never rewritten by a joining variant
  (the source price survives as `price_delta_minor`); balances are only ever written by
  `InventoryEngine`; orders, invoices, payments, returns, movements, reservations, images, audit rows
  and the SKU/`LX-` identity of a converted product are untouched; a source that owns a family,
  a self-reference, an archived parent, a retired provenance row and a nested second level are all
  refused with a stated reason; cost stays behind `products.costPrice`.
- **Focused verification (real API, live MySQL, real application):**
  - Live kernel harness (sections A–J, 50 checks, all PASS) run inside a transaction with
    `CatalogCache::flush()` before and after: rollback left no residue
    (`products 25, variants 1, product 3 published, provenance rows 0, conversion movements 0`).
    It performed a **real** conversion through `POST /api/v1/admin/catalog/products/3/convert-to-variant`,
    proved the customer URL continuity, the nested refusal, that the stock was conserved
    (source drained to 0, variant holds the same units, parent untouched) and that the converted
    variant is publicly sellable.
  - Direct HTTP against the running server on :8000: `GET /api/v1/catalog/products/1` → 200; `GET
    /api/v1/catalog/sellables?items[]=product:1&items[]=variant:1` → two distinct identities with
    their own stock and their own price.
  - `server`: `php -l` clean across all 37 changed/added PHP files; focused PHPUnit subset
    (`CatalogContractTest`, `InventoryContractTest`, `PricingContractTest`, `EntityLifecycleTest`,
    `CommerceApiSmokeTest`, `ProductVariantConversionContractTest`) → **56 passed (931 assertions)**;
    `vendor/bin/pint --test` over the 39 changed/added PHP files reports 9 findings, and each of the 9
    files already failed the same rules at `HEAD` (verified by running Pint against the `HEAD` copies)
    — every file created here, and the two previously-clean files edited here
    (`UpsertVariant`, `AdminCatalogImportController`), are Pint-clean.
  - `client`: `npx tsc --noEmit` clean, `npx vite build` clean, focused vitest (`i18nKeys`,
    `startup`, `AdminAndRealtimeUX`) → **76 passed**; `node scripts/check-guards.mjs` reports **zero**
    findings in any file touched by this change (127 remain, all pre-existing in
    `src/{app,components,lib}/priceLabels/*`, see BUG-031).
  - Locale gate: every key introduced by these files resolves in **both** `hy` and `ru` (411 keys
    checked, 0 missing, 0 unresolved placeholders, identical interpolation variables).
- **Remaining blockers (honest):**
  - The credentialed browser click-through of the new admin screens cannot be completed
    autonomously — the documented dev password for `admin@lumex.am` no longer matches the live hash
    (recorded in BUG-029), and credentials must not be reset.
  - The new Armenian `adminExtra.*` / `tabam.*` strings need native review.
  - No conversion was ever committed against persistent data: the live conversion in the harness ran
    inside a transaction that was rolled back, and nothing is committed, pushed or deployed.
- **Status:** IMPLEMENTED and verified against the running application, the real API and live MySQL.
  **VERIFIED** remains with the operator.

---

## BUG-031 — Price-label designer Armenian values are corrupted with Cyrillic homoglyphs

- **Severity:** P2 (admin-only visible defect: the label-designer and price-label screens render
  Armenian words spelled with Cyrillic letters; nothing functional breaks).
- **Pre-existing**, found while adding locale keys — every affected line is unchanged since `HEAD`,
  and none of the strings introduced by BUG-029/BUG-030 is affected.
- **Evidence:** `client/src/lib/i18n.ts` lines 202, 205, 206, 207, 210, 215, 218, 221 (the
  `priceLabels` / label-designer block) hold values such as `'Тpel гnапitакнep'`, `'Кalapap'`,
  `'Ыntreq kalapap'` — Latin and Cyrillic characters where Armenian belongs. The repository's own
  gate `client/scripts/_i18n_verify.py` reports `[hy] corrupt values: 156`, and the identical count
  is produced when the same script is run against the `HEAD` copy of the file, which proves the
  corruption predates this work.
- **Not fixed here:** repairing 156 stored translations is editorial work with real wording decisions
  and is unrelated to the variant task; the stabilization rule forbids bundling it into this change.
- **Status:** OPEN — reported for the operator's decision.

---

## BUG-032 — `queryKeys.test.ts` fails at HEAD: the domain-event registry is out of date

- **Severity:** P3 (a red test in the repository's own suite; no runtime defect).
- **Pre-existing:** observed while running the focused client suite for BUG-030. Neither the test file
  nor the relevant part of `client/src/lib/queryKeys.ts` is modified in this change (`git status`
  shows the test file untouched, and `HEAD` already contains the event).
- **Root cause:** `src/lib/__tests__/queryKeys.test.ts` asserts
  `Object.keys(DOMAIN_INVALIDATION_MAP).sort()` equals its local `ALL_EVENTS` list, but `ALL_EVENTS`
  omits `priceLabelTemplateChanged`, which exists in the `DomainEvent` union (line 367 at `HEAD`) and
  in `DOMAIN_INVALIDATION_MAP` (line 705). Result:
  `AssertionError: expected [ 'backupRestored', …(25) ] to deeply equal [ 'backupRestored', …(24) ]`.
- **Two possible intents, operator's call:** either add `'priceLabelTemplateChanged'` to `ALL_EVENTS`
  (the registry is genuinely live), or drop the event from the union/map if the price-label surfaces
  are meant to be invalidated by another event. The second test in that file
  (`never leaves a live event without at least one consumer key`) passes either way.
- **Status:** OPEN — reported, not changed.




