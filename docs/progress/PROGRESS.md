# LUMEX — Implementation progress

## V12 — Production readiness & launch package (COMPLETE — config + scripts, no deploy run)

Objective: make the completed V0–V11 platform installable on a production server once a
domain, server access and provider credentials are supplied. No rebuild, no new business
functionality, no production deployment performed, no destructive operations.

### Shipped

- `compose.prod.yaml` — containerized production stack separate from dev `compose.yaml`:
  nginx edge, php-fpm app, reverb, queue, scheduler, mysql 8.4, redis 7.4. Only nginx is
  published (80/443); MySQL/Redis internal; named volumes persist DB + media.
- `deploy/docker/{Dockerfile.php,Dockerfile.client,entrypoint.sh,php.ini}` — PHP 8.5-FPM
  (`--no-dev`, opcache, pdo_mysql/redis/bcmath/gd/intl/zip), multi-stage Vite→nginx build,
  boot that waits for deps and runs ADDITIVE `migrate --force` + caches only.
- `deploy/nginx/lumex.conf` — HTTPS/HSTS + security headers + CSP, SPA fallback, FastCGI→
  php-fpm, Reverb WS proxy, public `/storage` only (private disk never mapped).
- `deploy/.env.prod.example` + `deploy/server.prod.env.example` + `client/.env.production.example`
  + `.dockerignore` + `deploy/tls/README.md` + `deploy/logrotate/lumex.conf`.
- Ops: `deploy/scripts/{deploy,backup,restore,prod}.sh` + `make prod-*` targets; pre-deploy
  backup, retention, gated restore, scale/failed-job/restart handling.
- Commercial readiness: SPA always `http`+`backend` (no mock fallback); payment/SMS/email
  providers ship explicitly disabled with empty placeholders; cash/bank stay operational.

### Verification

- `docker compose --env-file … -f compose.prod.yaml config` → valid; `bash -n` clean on all
  five scripts. Dev stack, V0–V11 code and unrelated changes untouched; secrets git-ignored.

### Genuine launch blockers

- TLS cert + real domain are placeholders; must be supplied before live traffic.
- No external provider accounts (payments/SMS/email) — disabled by design until provided.
- Off-site backup destination, error tracking/APM and centralised log aggregation not wired.

---

## V10–V11 — Intelligent commerce & full system integration (COMPLETE — live E2E + all gates)

Objective: one operational LUMEX on real Laravel data; retire the demo catalogue in HTTP
mode without a rebuild. Laravel stays authoritative for prices, stock, orders and finances.

### Implemented

- **Catalogue transport**: `http/catalog.ts` + `http/catalogTransport.ts` map backend
  product/category/brand/media/availability payloads to the client `Product` shape. When
  `VITE_API_TRANSPORT=http` the `apiClient` facade uses the server only — no IndexedDB
  business authority, no fabricated products/stock/orders/payments, no silent mock
  fallback. Storefront (products, detail, by-ids, related/complementary, brands, search,
  sitemap, best-sellers) and admin (CRUD, media, bulk, CSV import/export) all wired.
- **Intelligent commerce**: search, suggestions, related, complementary, best-sellers and
  recently-viewed served from the merchandising engine over real data (hy/ru); popularity
  and sales history derive only from actual orders.
- **Local activation**: `client/.env` → `VITE_API_TRANSPORT=http` with backend + Reverb
  URLs; pending V8.3 finance/treasury migrations applied additively (data preserved).

### Integration blockers resolved (found by live E2E against dev MySQL)

- Additive idempotent migration `2026_12_18_008000_add_currency_to_inventory_movements.php`
  repairs live schema drift (`inventory_movements.currency`) that 500'd stock adjustments.
- `CatalogStructureSeeder` seeds real `select` `attribute_options` so the required-attribute
  publish gate is satisfiable without inventing specs.
- `OrderInventoryAllocation::warehouse()` relation added (order confirmation was 500-ing).
- New `POST /admin/payments/intents` + client `adminCreatePaymentIntent()` enable staff
  cash/bank recording on guest orders.
- Slug preservation fix: `ProductRequest.slug` → `sometimes|nullable`; `UpsertProduct`
  keeps the existing slug when the key is absent, regenerates only on explicit null (was
  causing a storefront 404 on attribute-only PATCH).

### Verification

- Live launch chain `server/.run/e2e.sh`: **23/23 PASS** — create product → upload image →
  receive stock → publish → storefront serve → guest cart/checkout/place → admin confirm →
  intent → attempt → cash capture → ship → fulfil → sales/best-sellers/inventory reports.
- Server: `pint --test` **900 files PASS**, `phpunit` **195 tests / 1613 assertions OK**.
- Client: `tsc --noEmit` clean, `check-guards.mjs` **29 rules PASS**, `vitest run`
  **416 tests / 48 files PASS**.

### Genuine launch blockers

- No production payment/SMS/email provider credentials — those integrations stay explicitly
  disabled; cash/bank are staff-recorded, never simulated.
- No browser (Playwright) rendered-control evidence for admin routes in this environment.
- `server/docs/openapi.yaml` still documents only the health endpoints.

---

## Promotion System — central «Ակցիաներ և զեղչեր» (COMPLETE — source + unit gates)

All discount surfaces now read and are managed from one destination. The pricing engine stays the only price authority; no historical order was touched.

### Implemented source

- Central page `/admin/promotions`: tabs All/Active/Scheduled/Finished/Drafts, kind filter, search, product deep link, quick actions (pause/resume/finish/archive/restore/duplicate/delete), conflict indicators; one editor with live preview, margin/below-cost warnings (admin-only), draft/schedule, multi-product selection and single-product “special final price”. Coupons stay a separate subsection.
- Read model `src/lib/promotions.ts`: folds product campaigns and category/brand promo rules into typed `PromotionRecord`s (lifecycle, preview rows, conflict analysis — lowest price wins, product-level beats a rule on an exact tie).
- Product editor: the discount form was removed; it shows a read-only promotion summary from the server-resolved `pricing` and links to the same central editor with `?product=<id>` / `?product=<id>&new=1`. The save payload no longer sends `discount`, so saving a product cannot wipe campaign metadata (`name`, `campaignId`, `draft`, `archived`).
- Pricing: typed `PricingSummary` on product responses; `resolveCatalogPricing` trusts the API-resolved price, re-evaluates the time window and applies only the wholesale/VIP tier — this fixes double-applied category/brand rules on storefront surfaces.
- Daily offer (presentation only): shows the linked promotion status, opens/creates the same promotion, warns when a countdown has no real deadline; the storefront card re-renders at expiry even when the countdown is hidden.
- Banners: optional `promotionProductId` drives a live `-N%` badge from resolved pricing (auto-hides on expiry); manually typed percentages in banner copy are flagged in the CMS editor.
- Legacy `/admin/discounts` → `/admin/promotions?tab=active`, `/admin/promo-rules` → `/admin/promotions?kind=category`; sidebar/dashboard/titles consolidated; hy/ru strings added with full key parity.

### Verification

- `npx tsc --noEmit`: PASS. `node scripts/check-guards.mjs`: PASS (23 rules).
- `npx vitest run src/lib/__tests__/pricing.test.ts src/lib/__tests__/promotions.test.ts`: 27/27 PASS (12 pricing incl. the `resolveCatalogPricing` double-resolve regression and `getDiscountStatus` draft/archived handling; 15 promotion lifecycle/preview/validation/conflict cases).
- Full `npx vitest run`: 281/283 PASS. The two failures are pre-existing and unrelated (their files are untouched): `mockApi.test.ts:121` expects `seedVersion` 12 while `seed.ts` is at 14 at HEAD; `syncDerived.test.ts:64` compares a rolling 30×24h window against store-calendar period KPIs.

### Known limits

- One product-level discount slot per product (campaigns group several products under shared terms); “special final price” applies to single-product creation only.
- Coupons and wholesale/VIP tiers remain separate concepts by design; the central page links to coupons.
- Legacy `DiscountsPage.tsx` / `PromoRulesPage.tsx` were removed during the safe-project cleanup; the redirects above now point at the central promotion page directly.

---

## Professional E-Commerce v7.0 — Run A (PARTIAL)

Scope: sections 01–05 only. Navigation/dashboard and core product operations are implemented in source; product simple-mode follow-through and runtime acceptance remain open. Runs B–D have not started. The v6 entry and older workstream results below are historical evidence, not verification of these changes.

### Functional inventory and disposition

Source inspection covered existing routes, roles, API boundaries, product/order data, inventory, finance, CMS/promotions, communication, settings, storefront and customer-account entry points. This is a source-level inventory, not an exhaustive rendered-control audit.

| Area / finding | Classification | Run A disposition |
| --- | --- | --- |
| Storefront search/catalog/PDP, cart/checkout, tracking, account and saved items | KEEP | Preserve existing capabilities, routes and pricing contracts; broader storefront changes belong to Run D. |
| Order management, payment/status history, delivery promises and financial snapshots | KEEP | Reuse filtered order views; no order/history rewrite. Supplier/manual-order/return workflow additions belong to Run B. |
| Inventory journal, discounts/coupons/promo rules, CMS editors, chat/moderation/outbox | KEEP | Preserve each distinct business capability; reorganize entry points rather than remove services. |
| Finance, settings, user permissions, audit and backup | KEEP | Preserve admin-only restrictions and existing advanced destinations. No finance-policy or backup-schema rewrite. |
| Sidebar organization and order-status navigation | SIMPLIFY | Eight business groups; query-aware order links reuse the existing page and RBAC. CMS child editors retain a selected hub entry. |
| Repeated dashboard quick-action presentation and product filter presets | MERGE | One quick-action area; one shared saved-view interface with non-destructive legacy preset migration. |
| Superseded product preset controls/state and duplicate quick-action presentation | REMOVE | Removed redundant presentation only. No route, unique business capability, test, service endpoint or business record removed. |
| Dashboard queues, period labels, direct management destinations | IMPROVE | Real counts and filtered links, store-calendar presets, equal-length comparisons, explicit sales/catalog-margin semantics; expanded reports retained. |
| Product editor density and save actions | SIMPLIFY | Advanced/specification/discount/delivery disclosures, draft/publish/add-another, SKU suggestion and inline category creation. Required validation remains; simple-mode work is not fully complete. |
| Inline price/stock/publication changes and single-form concurrency | IMPROVE | Edit-start versions, desired-state publication operations, pending/duplicate-submit guards, transactional version/collision checks and role-safe conflict responses. |
| Bulk changes, copies, archives, catalog health and barcode search | IMPLEMENT | Shared preview/commit operation, per-row results, durable backend receipts, stock/audit writes, archive/restore and health filters. Runtime behavior remains unverified. |
| Supplier/purchase, manual orders, richer customer management, bundles and other missing destinations | IMPLEMENT (later runs) | No placeholder navigation/screens added. Run B owns suppliers/manual orders/customer work; Run C owns wholesale/marketing/CMS/import expansion. |

### Implemented source

- Navigation: Overview, Orders, Products, Customers, Marketing, Website, Finance, Settings. Finance/Settings remain admin-only; merchandising shortcuts retain existing capabilities. Existing route definitions remain intact; no redirects were needed.
- Dashboard: today/yesterday/7 days/30 days/current month/previous month/custom presets; custom Apply validates an inclusive range of at most 366 days. Tasks link to new/confirmed/packed orders, overdue orders, pending reviews/callbacks, unread chats, low stock, missing prices/photos, expiring promo rules, and admin-only profitability warnings. Charts, top products/categories, recent orders, inactive-product/user totals and authorized audit detail remain in expandable reports.
- Product creation/editing: new records default unpublished; explicit draft/publish/add-another and saved preview; API SKU suggestion; bilingual inline category dialog outside the form; slug/SKU collision errors reveal advanced controls. Brand, SKU, specifications, barcode, variants and SEO use advanced disclosure; discounts and delivery overrides have disclosures. Final selling price/profit warnings remain visible. Existing image upload/reordering, bilingual validation, unsaved-change and conflict flows are retained. Dirty-editor copy/destructive actions are disabled; archived publication is disabled.
- Daily operations: inline price/stock edits capture the version when editing starts. Quick publication sends the intended active state, not a blind toggle. Product-form deactivation uses the same versioned preview/confirmation flow. Bulk category/brand/price/markup/discount/publication/stock/delivery/archive/restore/copy/delete changes use one dialog with selected count, before/after values, explicit confirmation, per-item results/errors and failed-row retry. Product/variant copies have new identities and zero stock, and remain unpublished.
- Data safety: new operations validate expected versions under the write lock, atomically write products/stock movements/audit/receipts, and replay identical confirmed requests without repeating mutations. Historical order references block operation/single deletion; archive preserves stock/history, and restore leaves publication off. Update/toggle also recheck their initial versions and commit audit atomically. Role projection covers operation results and touched conflict responses. Deletion undo now restores an authoritative stored snapshot rather than redacted UI cost/price data, rejects stale/identity collisions, and cannot overwrite later edits on replay; deletion/restore audit writes are atomic. Existing API facade, centralized invalidation and typed post-commit events remain in use.
- Discovery: barcode search; missing-photo, missing-price, low-stock, unpublished, archive and authorized profitability filters. Legacy product presets migrate to shared saved views without deleting the recovery copy or truncating imported entries. Malformed storage/write failures preserve usable in-memory views. Import shortcuts consume their one-shot query flag.
- Localization: matching hy/ru system strings in `src/lib/i18n.ts`; no new dependencies, store schema/version changes, seed changes or business data.

### Navigation paths

| Group | Existing destinations / added query shortcuts |
| --- | --- |
| Overview | `/admin`; add product → `/admin/products/new`; import → `/admin/products?import=1` |
| Orders | `/admin/orders`; `?status=new`, `confirmed`, `packed`, `shipped`, `delivered`, `cancelled`, `returned`; dashboard `?late=1` / `?atRisk=1` |
| Products | `/admin/products`, `/admin/categories`, `/admin/brands`, `/admin/inventory`; product `?health=missingPhotos`, `missingPrices`, `profitWarnings`, `?stock=low` |
| Customers | `/admin/moderation` with `?tab=reviews&pending=1` or `?tab=callbacks&pending=1`; `/admin/chats?unread=1`; `/admin/outbox` |
| Marketing | `/admin/discounts`, `/admin/promo-rules` (`?new=1`, `?expiring=1`), `/admin/coupons`, `/admin/content/daily-offer` |
| Website | `/admin/content`, `/admin/content/slider`, `/admin/content/media`; existing child editors remain reachable from the hub |
| Finance | `/admin/finance` (admin only) |
| Settings | `/admin/users`, `/admin/settings`, `/admin/audit`, `/admin/backup` (admin only) |

### Modified components and contracts

Paths are relative to `client/`:

- UI: `src/components/layout/AdminSidebar.tsx`; `src/app/admin/{DashboardPage,ProductFormPage,ProductsListPage,ChatsPage,ModerationPage,PromoRulesPage}.tsx`.
- New shared components: `src/components/admin/{ProductOperationDialog,QuickCategoryDialog}.tsx`.
- Services: new `src/services/productOperations.ts`; `src/services/{types,apiClient,mockApi,mockApiExtensions}.ts`; `src/hooks/admin/useAdminProducts.ts`.
- Shared logic/localization: `src/lib/{savedViews,pricing,queryKeys,validation,i18n}.ts`.
- Additive regression cases: `src/services/__tests__/mockApi.test.ts` (ten Run A cases); `src/lib/__tests__/savedViews.test.ts` (four migration/storage cases). Existing assertions/setup/configuration preserved.
- Existing documentation: this entry and `docs/API_CONTRACT.md` §E1, including operation semantics, role projection, archive/barcode filters and dashboard calendar definitions.

### Verification — distinguish from implementation

- Final `npm --prefix d:\Develop\Lumex\client run lint` (`tsc --noEmit`): PASS after all source/test edits, including deactivation and deletion-undo hardening. An earlier obsolete list `toggleMutation` reference was fixed.
- Direct dictionary key-set comparison using the installed TypeScript runtime: PASS, **2,416 hy / 2,416 ru keys**, identical sets. This does not prove translation quality, literal/dynamic usage coverage or rendered layout.
- Focused `npm test -- src/lib/__tests__/i18nKeys.test.ts src/lib/__tests__/savedViews.test.ts`: BLOCKED before collection in shared setup (`src/test/setup.ts:18`, `afterEach`), “Vitest failed to find the current suite.” Four saved-view migration cases were added afterward and have not executed.
- Focused `npm test -- src/services/__tests__/mockApi.test.ts -t "Run A:"`: same setup failure, **zero tests collected**. None of the seven cases present at that attempt passed or ran. They cover readonly preview, receipt replay/concurrency, stale mixed rows, duplication, archive/history, publication/delivery validation, concurrent form updates and manager privacy. Three additional deletion-undo cases were then added (private-field preservation/replay, collision rollback, forged/stale snapshots); those also remain unexecuted. All ten are type-checked only.
- `git diff --check`: PASS for tracked changes. Separate `git diff --no-index --check -- NUL <file>` checks for the three new source files emitted no whitespace diagnostics (exit 1 denotes added-file differences). No full guard/audit suite, production build, browser matrix, deployment, commit or push. No server/browser session or real business-data mutation performed in Run A.

### Open implementation, business decisions and deferred acceptance

1. **Run A is not complete:** additional translations and additional photos still use the existing always-visible shared controls; purchase-cost/markup tools remain visible only to authorized admins. Supplier, weight, dimensions, warranty and explicit related-product metadata controls are not implemented. Supplier selection depends on Run B; agree on remaining metadata semantics/units before adding unused fields. Do not describe this as the finished default simple mode.
2. Dashboard's primary action-order metric counts **new** orders; confirmed/packed counts are separate task links, not an aggregate metric. Expiring campaigns currently means active category/brand promo rules ending within seven days, not every coupon/CMS/direct-product campaign. Manual-order creation is deferred to the usable Run B workflow; no dead button was added.
3. Existing backend inferred-cost behavior for staff without cost access is unchanged. Decide how unknown purchase costs should be represented before claiming accounting accuracy; catalog margin is not realized business profit. The confirmed manager-undo cost-loss issue is fixed in source using stored deletion snapshots; runtime verification remains open. Deletions performed before this change lack that snapshot and cannot be safely undone through client-provided records.
4. Operation UI recovery is in-memory only; backend receipts survive retries with the same request, but reload/unmount does not recover that request. New-product creation and legacy CSV flows do not gain durable request idempotency here. Legacy writer/request-validation coverage is not exhaustive.
5. Resolve the shared test-runner failure without weakening assertions, then execute the focused API/migration/i18n cases. Add store-timezone boundary and mixed-result/retry event coverage. No broad test run is implied by this follow-up.
6. Runtime acceptance remains deferred: desktop/mobile/keyboard and long hy/ru copy; category creation retaining the draft; save/add-another and conflict reload/overwrite; archived restore/publication; bulk mixed failures/ambiguous response retry; role-restricted costs; cross-tab typed events/cart/catalog refresh. The historical v6 browser viewport blocker was not rechecked. No cross-device synchronization claim.
7. Next implementation checkpoint: close the remaining Run A simple-mode/safety items and record focused acceptance. **Next planned run: Run B, sections 06–11 — suppliers/purchases, inventory, orders/manual orders, returns and customer management.** Runs C and D remain unstarted.

---

## Professional E-Commerce v7.0 — Run B (PARTIAL — source implemented, runtime acceptance pending)

Run B extends the retail operations surface. All new endpoints are source-verified against the existing `runOperation` contract and route through the API facade; nothing was executed against a real store in this session and no commits were pushed.

### Implemented source

- **Purchasing & inventory**: `src/services/mockApiPurchases.ts` (suppliers, purchase documents, receipt posting with weighted-cost update, inventory journal). Existing `/admin/suppliers`, `/admin/suppliers/:id`, `/admin/purchases`, `/admin/purchases/:id`, `/admin/inventory` routes retain their `suppliers`/`purchases`/`inventory` capabilities.
- **Manual orders**: `src/services/mockApiOrders.ts` adds `adminCreateManualOrder` (`source: 'manual'`, `createdByStaffId`, optional `internalNote`, validated `customerId` link). `/admin/orders/new` UI uses the shared retail-operation guard, and OrderDetailPage exposes returns and customer profile entry points. `RETURN_REVIEW_REQUIRED` gate blocks direct status transitions to `returned` without an approved return record.
- **Returns & refunds**: `src/services/mockApiReturns.ts` implements list/detail/create/approve/reject/receive/refund; `financialAdjustments` store persists refund rows and OrderDetailPage aggregates them into the finance view. `/admin/returns` accepts `?orderId=` and `?status=` URL params; `/admin/returns/:id` shows the operation timeline and refund form with `RETURN_REFUND_*` guards.
- **Customers**: `src/services/mockApiCustomers.ts` adds `adminListCustomers`/`adminGetCustomer`/`adminSaveCustomer`/`adminAssignCustomerGroup` merging `crm`+`account`+`guest` sources, computing refund-aware net totals and explicit AOV denominator. New `/admin/customers` list and `/admin/customers/:id` (and `/new`) detail pages, `Users` nav item in the existing customers group, i18n `crm.*` block (hy + ru) and OrderDetailPage customer profile link. Chat conversations link only through `userId` — never by name.
- **Operation foundation**: `src/services/operationCore.ts` `retailActionSchema` extended with `return_*` and `customer_*` actions; `src/services/apiClient.ts` wires `retailMutation(..., 'return.changed' | 'customer.changed' | ...)` for post-commit realtime publishing. `src/lib/queryKeys.ts` `customerChanged`/`returnChanged` domains already mapped; hooks invalidate through `invalidateDomain`.
- **Database & backup**: IDB v9 (`customers`, `returns`, `financialAdjustments` stores with `by-user`/`by-phone`/`by-order`/`by-status` indexes) — additive; `retailBackup.ts` validates the cross-reference graph. No destructive migrations executed.
- **Localization**: All new UI strings have hy/ru entries in `src/lib/i18n.ts`; retail error codes (`RETURN_EXCEEDS_AVAILABLE`, `RETURN_REFUND_*`, `CUSTOMER_ALREADY_LINKED`, …) are localized alongside their service counterparts.

### Verification

- `npx tsc --noEmit` (via `npm --prefix client run lint`): PASS with the new services, hooks, routes, OrderDetailPage/ReturnsPage/CustomersPage/CustomerDetailPage integrations, sidebar item and i18n sections in place.
- Vitest suites (`src/services/__tests__/mockApi.test.ts`, i18n key tests) were **not re-executed** this session; the known shared-setup failure (`src/test/setup.ts:18` “Vitest failed to find the current suite.”) from Run A remains open. No new regression tests were added for customer operations.
- Playwright flows (`run-e2e`, `run-realtime-e2e`, `run-sync-e2e`, `qa-flows`, `qa-matrix`) not executed; no `npm run build`, no production deployment, no commit, no push.

### Open work / deferred acceptance

1. Focused Vitest cases for `mockApiCustomers`, `mockApiReturns`, `mockApiOrders` and `retailBackup` graph validation are not written; add once the shared setup issue is resolved without weakening assertions.
2. Runtime cross-tab `customer.changed` / `return.changed` delivery via `dev-relay.mjs` unverified; realtime docs list them as source contracts only.
3. Guest → CRM promotion currently creates a new `CustomerRecord`; merging an existing duplicate into an account-linked record is not implemented.
4. Return entry point uses inline form in OrderDetailPage; a dedicated “New return from order” wizard is not built.
5. Manager-role cost projection and per-store timezone boundaries for `netCompletedTotal` aggregation were not exercised in this session.

---

## Professional E-Commerce v7.0 — Run C (PARTIAL — source implemented, runtime acceptance pending)

Run C adds percentage-based wholesale / B2B pricing keyed on `CustomerGroup = 'wholesale' | 'vip'`, with the tier percentages held on `StoreSettings`. All work is source-level; no Vitest, Playwright, `verify-ux`, `test-responsive`, `vite build`, deployment, commit or push was performed in this session. Per-SKU wholesale prices, volume tiers, minimum-order rules, approval workflows and wholesale-only visibility remain deferred (likely Run D).

### Implemented source

- **Data model (additive, no version bump)**: `src/services/types.ts` — `StoreSettings.wholesaleDiscountPercent?` / `vipDiscountPercent?` (integer 0–100, 0/undefined disables) and `OrderFinanceSnapshot.wholesaleGroup?` / `wholesaleDiscountPercent?`. `db.ts` stays at v9; seed untouched; existing records remain valid with the fields undefined.
- **Pricing engine**: `src/lib/pricing.ts` — `resolveProductPricing(product, nowMs, promoRules, tier?: WholesaleTierInput)` applies the tier multiplier after product discount + best category/brand promo rule and before variant `priceDelta`, re-rounded to the nearest 10, guarded to an integer `[1, 100]` producing a strictly lower positive price; output gains `wholesaleApplied`. Stays pure; callers without customer context omit `tier`. Test cases added to `src/lib/__tests__/pricing.test.ts` (existing assertions preserved) — written but not executed (shared-setup blocker).
- **Resolution + hooks**: `src/services/mockApiCustomers.ts` — `getPricingGroupForUser`, `getWholesaleTierForUser`, `getCustomerPricingGroup` (reads `CustomerRecord` via the unique `by-user` index; no name/phone match; guests/staff/unlinked return `undefined`). `src/hooks/useCustomerPricingGroup.ts` — `useCustomerPricingGroup()` + `useWholesaleTier()`. Facade `api.getCustomerPricingGroup` exposed in `src/services/apiClient.ts`.
- **Money-authoritative server application**: `createOrder` (`mockApi.ts`) and the manual-order quote/commit pipeline (`mockApiOrders.ts`: `buildCustomerTier`, `computeQuote`, `adminQuoteOrder`, `adminCreateOrder`) re-resolve under the tier from the **raw** stored product inside the transaction and write the frozen `OrderFinanceSnapshot` fields; `validateCartLines` (`mockApiExtensions.ts`) uses the tier only for `currentPrice`. Manual orders derive the tier from `customerId`, never the acting staff user.
- **Client recomputation & storefront**: `ProductCard`, `ProductPage`, `ComparePage`, `DailyOfferCard`, `CartDrawer` and `CheckoutPage` re-run `resolveProductPricing(product, now, [], tier)` on base public products so the tier applies exactly once (server reads intentionally do not bake it in). Wholesale/VIP price chips, a cart footnote, a ProductPage caption and a checkout summary tier line were added; guests fall back silently.
- **Admin surfaces**: `SettingsPage` pricing section gains two integer inputs wired through `useAdminUpdateSettings` + `expectedVersion`; `CustomerDetailPage` shows a tier banner; `OrderDetailPage` shows the applied tier line from `order.finance`. Manual-order quote re-renders through the shared tiered pipeline. No new capability/route.
- **Invalidation & i18n**: `queryKeys.customerPricingGroup(userId)` added; `customerChanged` and `settingsChanged` domains invalidate it (and `storeSettings`); `settings.changed` publishes the two new `changedFields`. `src/lib/i18n.ts` gained hy + ru keys for the settings labels/hints/error, storefront chips, cart footnote, checkout row, customer banner and order tier line.
- **Documentation**: `docs/API_CONTRACT.md` §A bullets + new §E3 block; `docs/ADMIN.md` store-settings note; `docs/FINANCE.md` revenue-side discount note; this entry.

### Verification (only tsc + guards + key parity were run)

- `npx tsc --noEmit`: PASS.
- `npx tsc --noEmit --noUnusedLocals`: PASS. This required removing 7 unused imports/bindings that were pre-existing leftovers of the uncommitted Run A/B tree (`roundTo10` in ProductFormPage, `computeDiscountedPrice` in mockApiExtensions, `moneyAmount` in mockApiOrders, `ReturnCondition`/`OperationInput` in mockApiReturns, an unused `finance` destructure in the finance simulator, and a `void readOrderStockDeductions;` self-reference matching the file's existing convention). All removals are behavior-preserving.
- `node scripts/check-guards.mjs`: reports **77 violations, none introduced by Run C** — a grep of the output for every Run C file returns zero hits. The 77 are all pre-existing artifacts of the uncommitted Run A/B surface (`adminV7.*` i18n keys in the dashboard/product pages, direct `mockApi*` imports in the Run B customer/return pages, a `bg-gray-100` palette class and two inline query keys). They were left untouched to honour the "preserve uncommitted Run A/B work" constraint; remediating them belongs to a Run A/B completion pass, not Run C.
- Direct dictionary key-set comparison (installed TypeScript runtime): **2,506 hy / 2,506 ru keys, identical sets**, and every literal `t('...')` key added by Run C resolves in both dictionaries. The only unresolved literals in the whole tree are the pre-existing `adminV7.*` keys, unrelated to Run C. Parity does not prove translation quality or rendered layout.
- No Vitest, Playwright, `verify-ux`, `test-responsive`, `vite build`, deployment, commit or push performed.

### Open items / deferred acceptance

1. The pricing test cases and the money-path tier behavior are type-checked only; execute them once the shared Vitest setup failure is resolved.
2. No seeded product or customer is tagged wholesale by default, so tiered pricing is not exercised on live data until an admin sets a percentage and tags a group.
3. Runtime cross-tab refresh of a shopper's tier after a manager edits their group (same app instance) is not browser-verified; no cross-device consistency claim.
4. Per-SKU wholesale overrides, volume tiers, minimum-order rules, approval workflows, wholesale-only gating and segment analytics remain out of scope for Run C.

---

## Professional E-Commerce v7.0 — Run D (PARTIAL — source implemented, runtime acceptance pending)

Run D is a pricing-only deepening of Run C's wholesale / B2B tier: per-SKU absolute `wholesalePrice` / `vipPrice` overrides, a global quantity-based `volumeTiers` ladder on `StoreSettings`, and a `wholesaleMinOrderValue` minimum-order rule. Request/approval workflow, wholesale-only visibility gating, segment analytics and per-SKU/per-category ladders stay deferred. All work is source-level; no Vitest, Playwright, `verify-ux`, `test-responsive`, `vite build`, deployment, commit or push was performed. Uncommitted Run A/B/C work is preserved.

### Implemented source

- **Data model (additive, no version bump)**: `src/services/types.ts` — `Product.wholesalePrice?` / `vipPrice?` (integer AMD unit-price overrides), new exported `VolumeTier = { minQty; percent }`, `StoreSettings.volumeTiers?: VolumeTier[]` + `wholesaleMinOrderValue?: number`, and `OrderFinanceSnapshot.wholesalePricingMode?: 'percent' | 'volume' | 'override' | 'mixed'`. `db.ts` stays at v9; no store/index/migration; seed untouched; existing records valid with the fields undefined.
- **Pricing engine**: `src/lib/pricing.ts` — `WholesaleTierInput` gained `volumeTiers?` and `qty?`; `WholesaleApplied` gained `mode?` and `minQty?`; generic bound widened to include the override fields. Inside the `tier.group`-qualified branch the precedence is override (integer, `0 < x < finalPrice`) → `max(groupPercent, best volume-tier percent)` → group percent, with the existing nearest-10 rounding and `tiered > 0 && tiered < finalPrice` guard. Stays pure; callers without a group are unaffected. Run D precedence cases added to `src/lib/__tests__/pricing.test.ts` (existing assertions preserved; the one `toEqual` on a plain percent tier updated to include `mode: 'percent'`) — written but not executed (shared-setup blocker).
- **Resolution threading**: `useWholesaleTier()` (`src/hooks/useCustomerPricingGroup.ts`), `getWholesaleTierForUser()` (`src/services/mockApiCustomers.ts`) and `buildCustomerTier()` (`src/services/mockApiOrders.ts`) now carry `settings.volumeTiers`.
- **Money paths**: `createOrder` (`mockApi.ts`) builds the tier with `volumeTiers`, threads `qty` per line, throws `400 WHOLESALE_MIN_ORDER` (`{ min, subtotal }`) for an under-minimum wholesale/VIP order, and records `wholesalePricingMode`; `computeQuote` / `adminCreateOrder` (`mockApiOrders.ts`) thread `qty` and record the same mode hint but are **not** min-order-blocked; `validateCartLines` (`mockApiExtensions.ts`) threads line `qty` for `currentPrice`; `computeOrderFinanceSnapshot` (`src/lib/finance.ts`) writes `wholesalePricingMode` from an added `wholesale.mode`.
- **Client recomputation & storefront**: `CartDrawer` and `CheckoutPage` re-run `resolveProductPricing(..., { ...tier, qty })` per line, show a remaining-to-qualify min-order notice and block the place-order action while unmet (server `WHOLESALE_MIN_ORDER` maps to the same notice); `ProductPage` renders a volume-ladder hint for tier-qualified viewers; guests and untagged shoppers fall back silently.
- **Admin surfaces**: `SettingsPage` pricing section gained a `wholesaleMinOrderValue` integer input and a `useFieldArray` volume-tier repeater (minQty + percent rows, add/remove, up to 5) through the existing `useAdminUpdateSettings` + `expectedVersion` save; `ProductFormPage` gained optional `wholesalePrice` / `vipPrice` inputs in the cost-gated pricing area; `validation.ts` extended both schemas; `OrderDetailPage` renders a mode-aware tier line (volume / override / mixed chip).
- **Realtime & i18n**: `settings.changed` `changedFields` gained `volumeTiers` and `wholesaleMinOrderValue` (reusing the existing `settingsChanged` domain that already invalidates `storeSettings` + `customerPricingGroup`); no new event, capability or route. `src/lib/i18n.ts` gained 24 hy + 24 ru keys for the product overrides, settings ladder/min-order, storefront volume hint, cart/checkout min-order notices and the order-detail mode chips.
- **Documentation**: `docs/API_CONTRACT.md` new §A bullet + §E4 block; `docs/ADMIN.md` Run D pricing-depth note; `docs/FINANCE.md` revenue-side override/volume/mode-hint note; this entry.

### Verification (only tsc + guards + key parity were run)

- `npx tsc --noEmit`: PASS (exit 0). Required annotating `wholesaleMode` with the explicit `'percent' | 'volume' | 'override' | 'mixed' | undefined` union in `mockApi.ts` and `mockApiOrders.ts`, because the ternary otherwise widened `mode` to `string` against the `computeOrderFinanceSnapshot` parameter.
- `npx tsc --noEmit --noUnusedLocals`: PASS (exit 0). No unused symbols were introduced by Run D.
- `node scripts/check-guards.mjs`: **77 violations, none introduced by Run D** — identical to the Run C baseline and all in the pre-existing uncommitted Run A/B surface (DashboardPage 24, ProductsListPage 18, ProductFormPage 16, ProductOperationDialog 8, etc.). The 16 ProductFormPage findings are all pre-existing `adminV7.*` unresolved keys plus one raw query key; a grep of the output for every new Run D key returns zero hits. They were left untouched per the "preserve uncommitted Run A/B work" constraint.
- Direct hy/ru key-set comparison of `src/lib/i18n.ts` (esbuild + vm, then the throwaway script was deleted): **2,530 hy / 2,530 ru keys, identical sets** (2,506 from Run C plus 24 new per locale), and every literal `t('...')` key added by Run D resolves in both dictionaries. Parity does not prove translation quality or rendered layout.
- No Vitest, Playwright, `verify-ux`, `test-responsive`, `vite build`, deployment, commit or push performed.

### Open items / deferred acceptance

1. The Run D pricing cases and the money-path override/volume/min-order behavior are type-checked only; execute them once the shared Vitest setup failure is resolved.
2. Nothing is seeded with an override or a volume ladder by default, and no customer is tagged wholesale, so tiered pricing is not exercised on live data until an admin sets a percentage/override/ladder and tags a group.
3. Runtime cross-tab refresh of storefront pricing after a settings or override edit (same app instance) is not browser-verified; no cross-device consistency claim.
4. Request/approval workflow, wholesale-only visibility gating, segment analytics, per-SKU/per-category ladders and minimum-qty-per-line remain out of scope for Run D.

---

## Design System v6.0 — Premium Industrial Luxury (PARTIAL)

This section is the current visual-delivery status. The workstream entries below are historical snapshots; their v5 constraints, dimensions, screenshots and passing gates do not validate v6. `DESIGN_SYSTEM.md` now documents the implemented v6 contracts.

### Source delivered

- Foundation: exact deep-emerald/champagne/warm-neutral semantic palette; compatible old aliases; synchronized Tailwind v4, merge registry and guard allowlists; matching pre-hydration page colors. Fluid hy/ru/Latin typography, 6/8/10/16/20/24px geometry, flat plus five-level depth and centralized motion tokens.
- Shared UI: button/input/textarea/select/checkbox/radio/switch, badge/status, card/tabs/table, dialog/sheet/menu/tooltip, skeleton/empty/breadcrumb/pagination/stepper/quantity/price primitives consume v6. Armenian typography overrides now match each element's language and survive utility-layer typography.
- Storefront: solid 80/68px desktop header, stronger wordmark and cart; full-bleed carousel with adaptive content, alignment-aware neutral scrims, 700ms transitions and deferred slide images; 75/25 desktop hero/offer composition; warm Daily Offer; photo-first product cards, varied categories, flatter brand/benefit sections, warm PDP gallery/open purchase column and graphite footer.
- Customer journey: auth/account/notifications, wishlist/comparison, cart drawer/page, checkout, payment simulator, confirmation, tracking, invoice and support now have stronger hierarchy, warm summaries, flat item rows and solid sticky actions. Price/stock/finance calculations and payment/validation handlers were not rewritten.
- Administration: light sidebar with sage selection and brand rule, 1600px maximum, restrained table states and flat metrics. Metric cards retain a 152px floor matching dashboard skeletons; long-copy growth and actual CLS remain unmeasured.
- CMS/campaigns: preserved content ordering, visibility, localized fallback, dates, artwork, focal/alignment, links, publication/history and editor-shell permissions. Added optional `fallbackProductId` and shared storefront/editor offer selection. Scheduled explicit product selection enters manual mode without overriding hidden mode. The carousel editor now uses adaptive component sizing instead of the old fixed preview heights.
- Media: product editor retains upload/URL addition, six images, primary selection and drag/arrow reordering; adds position-preserving URL replacement with preview and SKU-accuracy guidance. Removed unrelated studio-photo selection. Category artwork preview/guidance and media filename/alt search with hy/ru alt warnings added. Existing media-library validation remains.
- Styleguide: `/dev/styleguide` has paired Armenian/Russian examples, palette/depth, button/badge variants, disabled/error form examples, default/line tabs, DataTable, four sheet directions, dialogs/menus/tooltips/toasts and commerce primitives.

### Old → new visual changes

| Area | Previous contract | v6 source |
| --- | --- | --- |
| Brand/canvas | SaaS sage with repeated green/glass surfaces | Deep emerald, warm neutrals, restrained champagne |
| Geometry/depth | 12/20/28px and three shadows | 10px controls, 16px cards, 20px categories, 24px campaigns/dialogs, five depth levels plus flat |
| Homepage | Repeated card compositions and fixed campaign previews | Full-bleed/adaptive campaigns, varied category scale, flat supporting sections |
| Products | Shared category stand-ins and generic image chooser | Truthful missing states, real-photo selection, warm contain-fit images and clear prices |
| Transactions/admin | Nested panels and decorative icon boxes | Separators, warm summaries, restrained metrics and operational density |

### Modified files by feature

Paths below are relative to `client/`.

- Foundation/docs: `DESIGN_SYSTEM.md`, `PROGRESS.md`, `index.html`, `tailwind.config.ts`, `scripts/check-guards.mjs`, `src/index.css`, `src/main.tsx`, `src/lib/{utils,motion,i18n,studioImages}.ts`.
- UI primitives: `src/components/ui/{badge,button,card,checkbox,dialog,dropdown-menu,input,radio-group,select,sheet,skeleton,switch,table,tabs,textarea,tooltip}.tsx`.
- Shared presentation: `src/components/common/{Breadcrumbs,EmptyState,LumexImage,Pagination,PriceBlock,QuantityStepper,SkeletonCard,Stepper}.tsx`.
- Storefront/merchandising: `src/app/public/{HomePage,ProductPage}.tsx`, `src/components/home/{HeroCarousel,DailyOfferCard,HomeBelowFold}.tsx`, `src/components/layout/{Header,Logo,Footer}.tsx`, `src/components/catalog/CatalogToolbar.tsx`, `src/components/product/{ProductCard,ProductGallery}.tsx`.
- Customer/transactions: `src/app/public/{CartPage,CheckoutPage,ComparePage,ContactPage,InvoicePage,LoginPage,OrderConfirmationPage,PaymentSimulatorPage,RegisterPage,TrackOrderPage,WishlistPage}.tsx`, `src/app/public/account/{AccountLayout,ProfilePage}.tsx`, `src/components/cart/CartDrawer.tsx`, `src/components/communication/NotificationBell.tsx`.
- Administration/media: `src/app/admin/{AdminLayout,CategoriesPage,MediaLibraryPage}.tsx`, `src/components/layout/AdminSidebar.tsx`, `src/components/admin/{DataTable,ImageUploader,StatsCard,StatusPill}.tsx`.
- CMS/styleguide: `src/components/admin/content/{DailyOfferEditor,HeroSlidesEditor}.tsx`, `src/app/public/StyleguidePage.tsx`, `src/hooks/useProducts.ts`, `src/services/{types,mockApiContent}.ts`. `src/services/seed.ts` has comment-only clarification; seed values/logic are unchanged.

### Photography blockers and exact management paths

- The seed baseline contains 300 placeholder-only products, **LX-1001–LX-1300**. `DESIGN_SYSTEM.md` §7 maps every SKU to its category using explicit +20 sequences. The live IndexedDB catalog has not been inventoried; administrator replacements must not be counted as missing without checking them.
- Six unique category photos and one hero photo are bundled. Thirteen category slugs lack bundled artwork; hand-tools and wrenches-pliers share one related photo. Distinct campaign/mobile and SKU-accurate photography still require owner assets. No images were fabricated, downloaded or reassigned.
- `LumexImage` now exposes missing photos instead of borrowing unrelated pictures. Product cards, galleries and the offer skip placeholder markers; other thumbnails honor the first stored primary image. Administrators should choose the intended real photo as primary.
- Banners: `/admin/content/banners`; carousel: `/admin/content/slider`; Daily Offer: `/admin/content/daily-offer`.
- Product images: `/admin/products` → product → Edit → Images, `/admin/products/:id/edit#sec-images`.
- Category artwork: `/admin/categories` → edit category. Homepage sections: `/admin/content/home`. Shared media/alt: `/admin/content/media`.

### Verification performed and limits

- `npm run lint` (`tsc --noEmit`): PASS after the v6 source edits. No production build was run.
- Direct dictionary check through the existing TypeScript runtime: PASS, **2,325 hy keys / 2,325 ru keys**, identical sets. No duplicate-key TypeScript errors.
- Focused `npm test -- src/lib/__tests__/i18nKeys.test.ts`: BLOCKED/FAILED in shared setup before collecting tests. Vitest reports “failed to find the current suite” at `src/test/setup.ts:18` (`afterEach`). Test files, setup, runner configuration and dependencies were left unchanged; literal-key coverage is not claimed.
- Eleven opaque text/background pairs were calculated at 4.79:1–16.16:1 (full table in `DESIGN_SYSTEM.md`). This is not rendered accessibility approval, especially for photography, opacity modifiers or CMS-authored overlays.
- Final `git diff --check`: PASS. Three added trailing-space lines in `HomeBelowFold.tsx` and Markdown hard-break spaces in this status section were corrected before the passing check.
- Native browser capture remains blocked by `NATIVE_BROWSER_VIEWPORT_UNAVAILABLE` (hidden/unattached viewport, 788×421; preview URL `http://127.0.0.1:3001/`). No completed v6 desktop/mobile screenshot inspection. The user was asked to reopen/focus the Browser view; no repeated workaround or screenshot matrix was used.
- Per fast mode: no comprehensive suite, full guard/audit script, production build, deployment, commit or push. Existing tests remain intact; guard allowlists were extended only for registered v6 tokens.

### Remaining work / resume point

1. Supply accurate SKU and missing category/campaign artwork; inspect existing live replacements before making an asset inventory claim.
2. Once Browser capture is available, inspect representative homepage, listing/PDP, styleguide and authorized CMS previews. Confirm actual hero/offer height, long hy/ru copy and image crops. The desktop target is 420–480px, not a verified measurement; adaptive content may exceed it.
3. Check 320px, phone, 788px tablet and desktop layout/fixed-layer clearance, populated saved-item/cart/checkout/order states, gallery/media replacement, keyboard/focus/reduced motion and invoice printing when expanded runtime verification is authorized. Device-width CMS frames are artwork/layout previews, not full media-query emulation.
4. Resolve the test-runner setup failure before relying on the existing i18n suite. Do not weaken assertions or treat direct key-set comparison as full usage coverage.
5. Keep QA issue **LX-1010 OPEN** (structural startup gate) separate from **LX-1011 historically FIXED in WS08** (query pooling). Neither was performance-revalidated here. LX-1015 photography, LX-1016 deployment-host verification and LX-1017 field CWV remain distinct.

Preserved: existing user changes/data, React/TypeScript, API/store/query/Zod contracts, pricing/finance/inventory, auth/RBAC, audit/invalidation/realtime and CMS fallback. No content was published, no database was reset or migrated, and no customer/admin business action was executed during this transformation. The only data-shape extension is the optional Daily Offer fallback product ID.

- **STOREFRONT:** source implemented; photography/rendered acceptance pending.
- **ADMIN:** source adapted; runtime acceptance pending.
- **CMS:** controls implemented/preserved; save/schedule/publish/history flows unverified.
- **CAMPAIGNS:** source implemented; final artwork, crop/contrast and panel sizing unverified.
- **FINAL STATUS: LUMEX DESIGN SYSTEM V6.0 — PARTIAL.**

---

# Historical record — Workstream 1 (storefront) progress

Scope: storefront + shared presentation components only. Backend swap boundary
(`src/services/apiClient.ts`), websocket URL, routes, store schemas, query keys,
Zod rules, mutations (RBAC/audit/invalidation/realtime) and checkout behaviour
are untouched.

## Protocol log

| Step | Value |
| --- | --- |
| Repository root | `d:\Develop\Lumex\client` (the workspace root is not a git repo) |
| Starting commit | `8a6afde` — "Finance Update" (`main`, tracks `origin/main`) |
| Working tree at start | clean (`git status --short` empty) |
| Checkpoint tag | `pre-storefront-ws1` (created before the first shared refactor) |
| Design source of truth | `DESIGN_SYSTEM.md` v5.0 (Sage Emerald, light surfaces, Manrope, JetBrains Mono for SKUs/codes/order IDs) |
| Missing docs | `AGENTS.md` and `PROGRESS.md` did not exist; this file is the created PROGRESS.md |

Gate baseline before any edit:

- `npx tsc --noEmit` → exit 0.
- `/` renders, 54 screenshots captured, **0** overflow, 0 console errors, 0 serious axe findings.
- Baseline screenshots: `docs/ux/ws1/before/` (`{route}-{locale}-{width}.png`).

Baseline flake recorded **before** any change (see `test:sync` below): the sync
harness probes a product page immediately after `networkidle`, while product data
(persisted store) resolves ~2 s later, so `main button:has(svg.lucide-cart)` can be
missing. Reproduced at HEAD with the same signature, so it is **not** a regression.

## Routes / widths / languages checked

- Routes: `/`, `/catalog`, `/search?q=ան`, `/product/:slug`, `/cart`, `/checkout`,
  `/wishlist`, `/compare`, `/track-order`, `/login`, `/dev/styleguide`.
- Widths: 320, 390, 768, 1024, 1440, 2560.
- Languages: `hy` and `ru` for every route/width combination.
- Page overflow measured as `documentElement.scrollWidth - clientWidth`:
  **0 px on all 132 combinations** (12 routes × 6 widths × 2 locales).
- Axe (wcag2a/2aa/21a/21aa) at 390 and 1440 on home, catalog, product, cart,
  checkout, search: **0 violations** after the fixes.

## Findings closed (Phase 1 — shared storefront UI)

| # | Status | Route / viewport / language | Finding | Fix |
| --- | --- | --- | --- | --- |
| 1 | FIXED | all mobile routes, hy+ru, 390 | `text-micro` was silently dropped by `cn()`: the registry in `src/lib/utils.ts` did not list the custom size tokens, so `text-micro font-semibold` → `text-emerald-800` removed the size and the bottom nav rendered 14 px / 24 px instead of 11 px / 14.85 px (`metric`, `radius-checkbox`, `shadow-edge` were dropped the same way) | Registered `micro`, `metric` in the `text` group, `checkbox` in `radius`, `edge` in `shadow` |
| 2 | FIXED | all routes, 390 | Back-to-top button was 40×40 at `bottom-5 z-30` while the mobile nav occupies y 779–844 → the control was fully hidden behind the nav and unreachable | 44×44 hit target, always stacked above the dock and the sticky bars (`bottom: 204px` on `/product/*`, `/cart`; `132px` elsewhere; `md:bottom-5`), `size-5` icon |
| 3 | FIXED | `/catalog`, 1024+ | Category, brand and spec lists had their own `max-h-60/56/64` scroll boxes inside an already scrolling sticky aside → rows were clipped mid-item and two scrollbars competed | `lg:max-h-none lg:overflow-visible` on the three nested lists |
| 4 | FIXED | `/product/*`, `/cart`, 390, hy | Footer content sat under the sticky action bar: the bar occupies 62–131 px from the bottom, the footer only reserved 96 px (`pb-24`), so the newsletter CTA was covered | Route-aware footer padding `pb-[calc(9.75rem+env(safe-area-inset-bottom))]`, `md:pb-[calc(5.5rem+…)]` on product/cart |
| 5 | FIXED | left/right sheets (mobile menu), any notched device | Drawer sides had `safe-bottom` but no top inset, so the header logo/close button could land under the status bar | `pt-[env(safe-area-inset-top,0px)]` on `data-[side=left\|right]` |
| 6 | FIXED | `/catalog`, 480–1023 coarse pointer | Filter button was 36 px (`sm:min-h-9`) and both toolbar selects were 36 px on tablets, below the 44 px coarse-pointer target | `min-h-11` filter button, `[@media(pointer:coarse)]:h-11` on both select triggers |

## Findings closed (Phase 2 — customer journey)

| # | Status | Route / viewport / language | Finding | Fix |
| --- | --- | --- | --- | --- |
| 7 | FIXED | `/cart`, 320/390, hy | Sticky bar CTA ("Գնալ պատվերի ձևակերպման", 292 px) squeezed the total block to 54 px, so "Ընդհանուր / 36 450 ֏" overflowed and sat underneath the button | Total block `shrink-0`, compact CTA string `cart.checkoutShort` (hy "Ձևակերպել", ru "Оформить"); measured bar `scrollWidth-clientWidth = 0`, 0 child collisions |
| 8 | FIXED | `/product/*`, 320/390, hy | Sticky bar price block collapsed to 10 px (invisible) because the qty + CTA group refused to shrink; at 320 the bar also overflowed by 46 px (hy) / 36 px (ru) | Price `shrink-0`, group `min-w-0`, compact CTA `product.addToCartShort` (hy "Ավելացնել"), qty stepper hidden below 360 px where the buy box keeps the same control; measured overflow 0 px |
| 9 | FIXED | `/cart`, 390, hy+ru | Axe `label-content-name-mismatch` (serious) introduced by an `aria-label` on the compact CTA: visible text was not part of the accessible name | Removed the overriding `aria-label`; visible label is the accessible name |
| 10 | PASS | `/`, 390 + 1440, hy | Hero CTA visible and clickable (y 403, 48 px tall), CMS fallback renders, no overflow | verified |
| 11 | PASS | `/catalog`, 390, hy | Mobile filter sheet opens, traps focus, exposes Apply + Clear, long lists scroll | verified |
| 12 | PASS | `/product/:slug`, 390 + 1440 | Gallery, price/discount, availability, delivery estimate, quantity and add-to-cart work; delivery chips are not truncated at 1440 (ru "Сегодня или завтра") | verified |
| 13 | PASS | `/cart` → `/checkout` → `/order-confirmation/:id`, 390 hy / 1440 ru | Totals, quantity change, delivery/payment selection, validation and confirmation (`ORD-10051`) work end-to-end | verified |
| 14 | PASS | `/checkout`, 390, hy | Invalid phone `+374` and invalid e-mail block the step, mark 2 fields `aria-invalid`, show localized errors, then recover; place-order is disabled until every step is complete; sticky bar never covers the fields, errors or totals | verified |
| 15 | PASS | all mobile routes | Mobile menu focus trap + `Escape`, visible focus ring (2 px emerald), skip link, safe-area offsets on nav/bars | verified |
| 16 | PASS | `/cart` drawer, 390, hy | Cart drawer (343×844) renders single-line item, quantity stepper, totals with VAT, free-shipping progress and full CTA; 8 buttons, smallest target 44 px; `Escape` closes it | verified (`docs/ux/ws1/after/flows/cart-drawer-hy-390.png`) |
| 17 | PASS | `/checkout`, 390, hy, keyboard only | `Tab` moves name → phone → e-mail with a visible ring, `Tab` reaches «Հաջորդ» and `Enter` advances to step 2 without a mouse | verified (`docs/ux/ws1/after/flows/drawer-keyboard.json`) |

## Evidence

Screenshot matrix (full page, both locales):

- Before: `docs/ux/ws1/before/{route}-{locale}-{390|768|1440}.png` (54 files)
- After: `docs/ux/ws1/after/{route}-{locale}-{390|768|1440}.png` (54 files)
- Flows: `docs/ux/ws1/after/flows/` (menu open, keyboard focus, cart bottom, checkout validation, confirmation)
- Sticky bars: `docs/ux/ws1/after/bars/{product|cart|checkout}-{locale}-{320|390}.png` + `report.json`
- Standard UX pack: `docs/ux/after/` (176 PNGs, produced by `scripts/verify-ux.mjs`)

Before/after pairs used for review (same route, data, language, viewport):

| Pair | Viewport | Language | What changed |
| --- | --- | --- | --- |
| `home-hy-390` | 390×844 | hy | Bottom nav labels now 11 px/14.85 px (were 14 px/24 px), back-to-top no longer hidden behind the nav, footer no longer clipped |
| `catalog-hy-1024` / `catalog-hy-1440` | 1024, 1440 | hy | Filter sidebar rows are no longer clipped by nested scroll boxes |
| `product-hy-390` | 390×844 | hy | Sticky bar shows the price (was collapsed to 10 px) and the compact "Ավելացնել" CTA, no horizontal overflow |
| `cart-hy-390` | 390×844 | hy | Sticky bar shows "Ընդհանուր / 36 450 ֏" next to "Ձևակերպել"; footer newsletter CTA is fully reachable |
| `checkout-hy-390` | 390×844 | hy | Validation marks both invalid fields, sticky bar stays clear of fields/errors/totals |

Scripts added for reproducibility: `scripts/ws1-probe.mjs` (overflow matrix, axe,
screenshots), `scripts/ws1-flows.mjs` (16 interaction checks), `scripts/ws1-drawer.mjs`
(cart drawer + keyboard-only checkout), `scripts/ws1-measure.mjs` (sticky-bar
overflow/collision audit), `scripts/ws1-shot.mjs` (single-shot metrics).

## Gates (actual output)

| Gate | Result |
| --- | --- |
| `npx tsc --noEmit` | exit 0 |
| `npx vitest run` | 25 files, 235 tests passed (260 s) |
| `npx vite build` | success (18.9 s; only the existing >500 kB chunk advisory) |
| `node scripts/check-guards.mjs` | `check:guards PASS — 23 hygiene & token rules clean across src/` |
| `npm run test:e2e` | PASS — storefront, orders, admin RBAC, communication, XSS, persistence, 320/375/768/1280 |
| `npm run test:sync` | FAIL — pre-existing flake (see below); latest run: hy 11/11 rows PASS, ru 8/11 |
| `npm run test:responsive` | PASS — 304 states, 0 overflows, 0 errors, 0 <16 px inputs, 0 <44 px touch targets |
| `node scripts/verify-ux.mjs` | PASS — 176 PNGs in `docs/ux/after` |

`npm run test:sync` detail: three runs on this branch failed the `split-shipments` row
(`hy` twice, `ru` once) and two `ru` runs additionally failed `order-status` and
`settings-free-shipping` with long click/`waitFor` timeouts. Diagnostics:
"Could not add a second distinct in-stock product to the cart (48 cards; /product/…: no
add button)". A product page renders its skeleton for ~2 s after `networkidle`
(persisted-store hydration: measured `main` innerHTML 713 B at 1 s, 82,984 B at 3 s),
and `run-sync-e2e.mjs#addSecondDistinctProduct` inspects
`main button:has(svg.lucide-shopping-cart)` immediately. Reproduced at the untouched
baseline commit (`git stash` → run → restore) as `ru:split-shipments` with the identical
diagnostics, therefore **not** caused by this workstream. No guard, test or assertion was
weakened.

## Blockers

1. `npm run test:sync` cannot be made green from the storefront: the failure is a
   timing assumption in `scripts/run-sync-e2e.mjs#addSecondDistinctProduct` that also
   fails at the starting commit. Fixing it requires changing the sync harness (out of
   the Workstream 1 scope) rather than the storefront.

Everything else in the exit criteria was executed and verified.

## Workstream 01 — Homepage & global navigation

Fast implementation pass over the storefront entry points. No build, tsc, test,
Playwright or audit script was executed in this workstream (deferred to the final
audit); no guard, test or assertion was touched.

Touched files: `src/index.css`, `src/components/common/Section.tsx`,
`src/app/public/HomePage.tsx`, `src/components/home/HomeBelowFold.tsx`,
`src/components/layout/Header.tsx`, `src/components/communication/NotificationBell.tsx`,
`src/components/product/ProductCard.tsx`, `src/components/product/ProductGrid.tsx`,
`src/lib/i18n.ts`, `src/services/contentSeed.ts`,
`src/components/common/LumexImage.tsx`, `DESIGN_SYSTEM.md`.

- Container `--lumex-container` 1280 → **1360 px** (doc updated); section rhythm
  `Section` `py-8 / md:py-10 / lg:py-14`.
- Hero rebuilt: full-bleed `LumexImage` background + directional emerald gradients
  (vertical under `md`, horizontal from 25 % to `emerald-900/10` above), single
  content column capped at 62–64 %, `min-h` 340/380, 48 px CTAs, one-line-ish
  Armenian headline «Պրոֆեսիոնալ գործիքներ», subtext «Գործիքներ և պարագաներ…
  Հայաստանում։», CTA «Անցնել կատալոգ» / «Դիտել զեղչերը» (+ ru). Hero 9/12,
  daily offer 3/12 with a matching-height card (image + discount badge overlay).
- Categories: compact heading (no subtitle), grid `2 / 3 / 4`, gaps 16 px,
  hover `-translate-y-0.5` + image `scale-[1.03]`, `duration-200`, reduce-motion
  guard kept; heading block `mb-6 lg:mb-7` everywhere.
- Header: 60/72 px (56/64 scrolled), catalog trigger + search field 44 px,
  search `max-w-3xl`, all header icons 20 px, `⌘K / Ctrl K` label per platform,
  desktop language switch at `xl`, 150–200 ms enter animations on the search
  suggestions, mega menu and mobile search sheet.
- Offer card height: the product `<img>` intrinsic portrait ratio inflated the
  grid row to 559 px (hero inherited it). Image slot is now `lg:aspect-[4/3]` +
  `min-h-0`, so hero/offer both measure **389 px** at 1366×768 (380 at 1280,
  340 at 768, 362 at 390) — inside the 340–400 px target.
- `LumexImage`: a cached image can decode before the `load` handler attaches, so
  the frame stayed transparent (measured `complete: true`, `opacity: 0`). Added a
  ref + `complete/naturalWidth` reconcile on every source change.
- Copy lives in `i18n.ts` (hy/ru parity) and as CMS **seed defaults** only;
  admin-authored hero content still wins via `tr(hero?.x, t(...))`.
- Measured after the edits (dev server, same-origin iframes): hero 389 / offer
  389 px at 1366×768, category image row starts at y 634 (134 px of photography
  in the fold), 0 px horizontal overflow, 0 console errors at 1366/768/390.
- Not done / deferrable: hero photography is still the single studio hero asset
  (no campaign crop); at 1366×768 only the top ~134 px of the category imagery
  is inside the fold (a full row fits from 768 px width); `docs/ux/after`
  screenshot pack predates these edits.

## Workstream 02 — Catalog & product experience

- Refined catalog/search/category/brand listings, toolbar, filters and mobile sheet; retained the 1360px container and URL-backed behavior.
- Unified product cards, price hierarchy, permanent cart actions and matching skeletons; refined product details, delivery disclosure, gallery zoom/focus return, information accordions and recommendations.
- Updated wishlist counts and comparison imagery, controls, sticky specification labels and contained table scrolling. Added matching Armenian/Russian strings.
- Pricing, inventory, cart stores, API contracts, schemas and image assignments were not changed. Dedicated photography remains missing for the user-reported 300-product / seven-original-image catalog.
- Quick native preview only at 788×687: catalog alignment and product purchase layout inspected; wishlist/compare were empty. Desktop resizing was unavailable. The tablet gallery height was subsequently capped; that adjustment was not visually rechecked.
- Remaining: floating contact/chat dock overlaps catalog card text at that viewport; the 1366×768 first-row target, populated saved-item layouts and comprehensive responsive/accessibility flows remain unverified.
- Automated tests: **DEFERRED TO FINAL AUDIT (Workstream 07)**. No TypeScript check, production build, Playwright/Vitest run or audit script was executed; tests and guards remain untouched.

## Workstream 01 — Homepage & navigation refinement

- Refined Header, Logo, LanguageSwitch, MobileBottomNav and FloatingContactWidget: matching 44px search/catalog actions, compact tablet language selection, keyboard-linked search suggestions, mobile loading/empty states, localized drawer controls and bounded scrolling. The tablet/desktop support dock now has a 44px-wide vertical footprint; existing safe-area/funnel behavior is retained.
- Refined HomePage and HomeBelowFold: compact hero typography and directional overlay, wrapping CTAs, contained offer imagery, simpler category/section headings, CMS product-rail titles, newsletter sizing, benefits and promotional surfaces. Added opt-in compact heading/embedded-recent presentation; separate CMS rail groups now maintain independent selections and queries.
- Preserved prior Workstream 02 edits, CMS-authored copy and ordering, routes, API contracts, stored data, pricing and stock logic. Added matching hy/ru back-action text and documented scoped typography tokens; container remains 1360px (12px side padding below 360px).
- Quick native preview at 789×687 only: homepage, catalog dropdown and `bo` search suggestions inspected; query cleared without submitting. Native resizing unavailable. No obvious header/hero/offer clipping observed; desktop category-fold target, mobile flows, long CMS content and all fixed-widget collisions still need final-audit confirmation.
- Photography gap remains: shared studio imagery can mismatch individual products (visible on the offer card). No new or reassigned images.
- Automated tests: **DEFERRED TO FINAL AUDIT**. No tests, TypeScript checks, builds, Playwright, audit scripts or screenshot matrices run; existing tests and guards unchanged.

## Workstream 02 — Catalog & product refinement (PARTIAL)

- Refined catalog/search/category/brand headings, shared cards/list skeletons, toolbar, active chips, price range and filter sheet. Added wrapping delivery text, wishlist pending/error feedback and correctly linked filter labels. Counts now appear once near catalog headings; scoped tablet/standard-desktop gutters reserve room for support launchers without changing the 1360px container or global dock.
- Refined ProductPage, ProductGallery, PriceBlock, wishlist/comparison and related/recent sections: bounded fullscreen zoom, review navigation, purchase-control sizing, responsive comparison columns and unresolved saved-item notices. Added matching Armenian/Russian strings.
- Preserved Workstream 01, pricing/inventory/cart rules, stores, API contracts, schemas, query keys, user data and image assignments. Dedicated photography remains missing for the user-reported 300 products / seven originals; no images generated or reassigned.
- Quick native preview at 789×687: catalog grid/list and filter sheet, product gallery/zoom and empty saved-item pages inspected. Follow-up page snapshot confirmed one catalog count; screenshot capture was unavailable, so final gutter geometry was not visually rechecked.
- Remaining: 1366×768 first-row target, populated wishlist/comparison, narrow-mobile sticky controls, responsive/accessibility coverage and fixed-widget clearance need final-audit confirmation. An unresolved footer `{{year}}` appeared in the earlier snapshot and remains outside this pass.
- Automated tests: DEFERRED TO FINAL AUDIT. No tests, TypeScript checks, production builds, Playwright/Vitest, audit scripts or screenshot matrices run; tests and guards unchanged.

## Workstream 03 — Cart, checkout & order experience

- Refined CartDrawer/CartPage: full-width mobile / 440px desktop drawer, one close action, quantity counts, touch-friendly rows, compact empty states, expandable coupons with calculated savings, consistent totals and 340–380px sticky page summary.
- Refined CheckoutPage/FieldWrapper: retained the three-step flow; added 48px/16px controls, linked inline errors, invalid-step focus, delivery fees/estimates from existing helpers, disabled-method presentation, explicit demo payment copy and synchronous submission protection without changing idempotency keys or payloads.
- Refined confirmation, tracking, OrderTimeline, payment simulator and invoice: honest order/payment distinction, cancellation/return states, stored-event timestamps, product/totals summary, consistent SVG actions and contained/print-friendly invoice tables. Added matching hy/ru strings.
- Workstream 02 dock overlap: source fix implemented using shared measured navigation/purchase/cookie clearance, a container-aware support gutter, coordinated chat/back-to-top visibility and footer clearance. Replaced page-local gutter patches; chat now has Escape/focus return. Geometry across 740–1024px still needs visual confirmation.
- Quick preview attempt only: existing preview loaded at 788×687, but native visual capture was hidden/unattached; snapshot cart count was 0. No visual pass claimed. Populated cart/checkout/orders, desktop product position, populated wishlist/comparison, print and comprehensive responsive/accessibility checks remain unverified. Existing photography and footer `{{year}}` limitations remain; pre-existing drawer versus cart/checkout backorder eligibility differences were preserved for final-audit review.
- Preserved prior work, API/data boundaries, IndexedDB, schemas, Zod rules, query keys, pricing/delivery helpers, role checks, audit/invalidation/realtime paths, tests and guards. No deployment or commit.
- Automated tests: DEFERRED TO FINAL AUDIT (Workstream 07). No tests, TypeScript checks, builds, Playwright/Vitest, audit scripts or screenshot matrices executed.

## Workstream 04 — Customer account & communication

- Refined login, registration, recovery, password controls and dialogs; unified the account shell, real-data overview/recent orders, profile, order history/details, addresses and password settings. Existing routes, validation, authentication, cancellation and persistence contracts are preserved.
- Refined notification dropdown/page and preference switches: typed icons, loading/error/empty states, read actions, chat links, explicit simulated email/SMS delivery and stable notification toast IDs. Existing realtime subscriptions, permissions and invalidation remain intact.
- Refined chat and contact dock: working-hours wording without operator-presence claims, loading/start feedback, timestamp-aware read receipts, wrapping messages, minimize/close, reduced-motion scrolling, visual-viewport keyboard clearance and coordinated overlay visibility. Consolidated messenger selection, outside/Escape dismissal, truthful clipboard feedback and existing callback access.
- Refined configured contact actions, callback form, FAQ accordion associations, shared support/legal reading layout and wishlist empty states. CMS content and legal/warranty/delivery/return policies are unchanged; matching hy/ru UI strings added.
- Quick preview availability check only: the browser contained only `about:blank`; no existing local preview was available. No server was started and no visual pass is claimed. Account flows, notification controls, chat keyboard behavior and responsive/accessibility coverage remain unverified.
- Deferred: 788px dock visual verification; populated wishlist/comparison and checkout verification; invoice print inspection; existing backorder inconsistency; missing product photography; footer limitations; production direct-route verification; complete automated validation.
- Automated tests: DEFERRED TO FINAL AUDIT (Workstream 07). No tests, TypeScript checks, builds, Playwright/Vitest, audit scripts, screenshot matrices, deployment or commit. Existing tests and guards untouched.

## Workstream 05 — Administration refinement (IMPLEMENTED — source)

- Source refinement completed across the whole administration surface: shell/sidebar/topbar, shared tables/dialogs/feedback, dashboard and charts, orders and fulfillment, products/editor/inventory, categories/brands, finance overview/margins/reports/tools/settings, coupons/discounts/promotion rules, chat, moderation/callbacks, outbox/templates, CMS hub/editor/pages/media and shared fields, and the system pages (settings, users, audit, backup/restore).
- Finance keeps four primary KPIs plus twelve expandable indicators on unchanged calculations; daily revenue/contribution share a zero-inclusive scale that shows losses. `src/lib/finance.ts`, API signatures/types, Zod schemas, query keys, invalidation maps, typed realtime events and cross-tab sync are untouched.
- System pass specifics: SettingsSection now owns a saving-aware fieldset, wrapping navigation and denser padding; unnecessary `font-mono` on numeric/date/contact inputs replaced with tabular sans and language attributes added to hy/ru region/ETA fields; the redundant pristine fixed mobile save bar was removed in favor of the shared sticky/header save. Users gained a role-change confirmation (no more immediate write on select), honest order/LTV availability instead of fallback zeros, named/wrapping search and pending-safe actions. Audit localizes actor roles, fixes the export failure toast (error, not "empty") and uses shared loading. Backup separates the destructive restore path with a sensitive-operations notice, a two-stage review panel (selected file, version, exported date and real store counts from the payload) and confirmation before any import.
- Truthful feedback corrections retained: coupon clipboard/usage, chat timestamp-aware read receipts, moderation/newsletter error and loading states, outbox simulated-delivery notice, and CMS loading/error states no longer masquerade as empty/healthy data; publish/schedule require saving dirty edits and version restore requires confirmation.
- Shared admin CSS scoped via `.lumex-admin-surface`; added explicit min-height floors so `height:auto` no longer shrinks intentionally larger (h-12/h-14) buttons. `DESIGN_SYSTEM.md` page-header contract updated to match the `text-section`/stacking implementation.
- Permission-sensitive areas preserved: manager cost/profitability restrictions, administrator-only finance, route guards and API role checks, self-action and last-admin blocks, RBAC-driven navigation, audit trail. No operational mutations, messages, promotions, CMS content, settings writes, imports, restores or role changes were executed; no data seeded or overwritten.
- Earlier deferred items remain: 788px dock, populated wishlist/comparison/checkout, invoice print, backorder inconsistency, missing photography, footer limitations, production direct routes and comprehensive responsive/accessibility verification. CMS restore-confirmation dialog focus/busy-fieldset and settings fieldset-disable behavior are not yet runtime-checked.
- Automated tests: DEFERRED TO FINAL AUDIT (Workstream 07). No tests, TypeScript checks, builds, Playwright/Vitest, audit scripts, screenshot matrices, deployment or commit. No local preview was available; source changes have not been runtime validated.

## Workstream 06 — Complete visual finalization (IMPLEMENTED — source)

- Resolved the long-standing footer interpolation defect: `Footer.tsx` now strips a literal `{{year}}` token from CMS-authored copyright (`contentSeed`/`siteInfo.copyright`) and substitutes the current year, so the bottom bar renders `© 2026 LUMEX …` instead of leaking the raw placeholder. The i18next `footer.copyright` path already interpolated `{ year }`; the admin-editable string and `new Date().getFullYear()` source are preserved.
- Added a pre-hydration page background/foreground (`index.html`) mirroring `--bg-page`/`--ink`, so the initial paint matches the app surface and there is no white flash before the bundled CSS loads (loading experience, section 09).
- Cross-platform consistency audit (source-level) confirmed Workstreams 01–05 already converged the shared surface: **0** hardcoded hex/rgb in `.tsx`, **0** default Tailwind palettes (gray/slate/zinc/neutral), **0** emoji-based interface controls (only the typographic `©` mark), `font-mono` confined to technical identifiers (SKU/code/order id/asset id/version/filename/template vars), and every hover-lift (`-translate-y-0.5`), image zoom (`scale-[1.03]`) and `transition-all` guarded by `motion-reduce` fallbacks. `src/lib/motion.ts` is a coherent reduced-motion-aware preset set; `overflow-x-hidden` appears only on contained popover/dropdown surfaces, never as a global page-overflow hack. No regressions were introduced by prior workstreams that required correction, and no already-refined code was rewritten to avoid unverified churn.
- Scope discipline: motion/global tokens and admin surfaces were reviewed and intentionally left as-is because they are consistent; changing shared durations or re-theming stable primitives without a running preview would be destabilizing scope expansion rather than a visible improvement.
- Permission-sensitive areas preserved: no business rules, financial calculations, pricing/inventory logic, RBAC/route guards, API contracts, schemas, query keys, IndexedDB data, tests or guards were touched; no data was seeded or overwritten; nothing committed or deployed.

### Consolidated deferred verification checklist (Workstreams 01–06 → final audit / Workstream 07)

- 788px (and 740–1024px) floating dock / chat / back-to-top / sticky-bar clearance and the footer clearance geometry — needs live visual confirmation.
- Populated wishlist, comparison, cart and checkout states; keyboard-only and validation-recovery flows.
- Invoice printing and print-surface layout.
- Documented backorder eligibility inconsistency (drawer vs. product/cart/checkout) — left unchanged by instruction.
- Missing dedicated product photography (shared studio imagery can mismatch individual products) — recorded for later asset replacement, no images invented or reassigned.
- Production direct-route 404/deep-link behavior.
- Mobile virtual-keyboard viewport clearance.
- Admin runtime specifics: CMS restore-confirmation dialog focus + busy-fieldset, settings fieldset-disable during save, and backup two-stage restore review.
- Full automated gate sweep: TypeScript check, production build, Vitest, Playwright e2e/realtime/sync, responsive matrix, axe/accessibility and screenshot matrices — all DEFERRED TO FINAL AUDIT (Workstream 07); tests and guards remain untouched.
- Automated tests: DEFERRED TO FINAL AUDIT (Workstream 07). No tests, TypeScript checks, builds, Playwright/Vitest, audit scripts, screenshot matrices, deployment or commit were run for this workstream. No local preview was available; the two source changes above have not been runtime validated.

## Workstream 07 — Complete system validation (final audit + auto-fix)

- Baseline re-established at `21f77f5` before any edit: `tsc` 0 errors, `check-guards` 23 rules clean, production build ok, `vitest` 239 tests in 25 files, browser E2E, sync matrix 22/22, delivery E2E, realtime E2E, responsive sweep 305 states, 16-width × 27-route matrix 832 states, deferred-item flows 33/33, backorder policy 5/5. No test, guard, assertion or skip was added, removed or weakened; nothing was committed, pushed, deployed or deleted, and no user data was reset.
- Every item left on the WS01–06 deferred checklist was executed in a real browser against the production preview: 740–1024px floating dock / chat / back-to-top / cookie-banner clearance, populated wishlist / compare / cart / checkout / orders / notifications / admin tables, invoice print surface, footer year token, initial loading and CLS, admin runtime (CMS restore confirmation, focus and busy fieldset, settings save state, backup two-stage review, users role-change confirmation), and a simulated mobile virtual keyboard.
- Twelve defects were fixed at source and re-verified with the check that found them: backorder eligibility parity drawer → cart → checkout (LX-1001); atomic base+variant stock restore, no invented stock on a cancelled backorder, discontinued products refused (LX-1002–LX-1004); cart/checkout CLS 0.28–0.61 from a route fallback that collapsed to a short page (LX-1005); CSV formula injection in the three admin exports (LX-1006); floating-dock / cookie-banner clearance race at 740–1024px (LX-1007); LCP paint held behind `LumexImage`'s opacity gate plus lazy catalog hero images (LX-1008); admin KPI skeleton 128px against a 152px card (LX-1009); axe sampling the cart's busy checkout CTA (LX-1012); dishonest cold/warm performance sampling (LX-1013); SPA deep-link fallback via `vercel.json` (LX-1014).
- Regression coverage was added where the rules changed (cancel/restore, discontinued ordering, idempotency, CSV neutralisation) together with new harnesses `scripts/qa-matrix.mjs`, `qa-flows.mjs`, `qa-backorder.mjs`, `qa-perf.mjs`; `scripts/verify-ux.mjs` gained a bounded settle wait and the WCAG 1.4.3 inactive-control exemption. Guards still pass on the final source.
- Final gates on the final source: `tsc` 0, guards clean, build ok, `vitest` 239 passed, E2E PASS, `verify-ux --mode=after` PASS (176 states, 0 serious/critical axe), CLS and INP inside budget on all 28 measured states, LCP 23/28 (home 2088/1336 desktop and 1404/984 mobile).
- Recorded instead of papered over: first-load LCP is structurally gated by `SeedGate` (LX-1010 — the only LCP rows over budget are the two data-gated routes, catalog 2524–2568ms and product 3052–3076ms) and `/catalog` mounts three queries at once (LX-1011); shared studio photography remains (LX-1015). Blocked in this environment: host-side SPA verification (LX-1016, deployment is forbidden) and any field Core Web Vitals claim (LX-1017, the IndexedDB backend has no field data).
- Preservation: Sage Emerald v5.0 tokens, 1360px container, WS01–06 layout work, React + Zustand, IndexedDB schema, API contracts/routes/zod schemas, pricing/inventory/RBAC and audit rules, i18n-only strings with hy/ru parity, the `apiClient` boundary, `LumexImage` + `studioImages.ts`, Lucide icons and `RouteScrollManager` are unchanged. No `any`, `ts-ignore`, `eslint-disable`, skipped test, weakened assertion or bypassed guard was introduced.
- Deliverable: `FINAL_QA_LEDGER.md` — gates, every defect with repro/root cause/fix/revalidation, open and blocked items, performance before/after, section coverage §02–§22, security review, preservation audit and files touched. Evidence: `reval-*.log` in the project root, 176 screenshots in `docs/ux/after/`, matrix/flows/backorder JSON in `lumex-qa-ws7/`. (Those evidence captures were git-ignored local artifacts and were purged in the 2026-12-08 repository cleanup; all results remain transcribed in the ledger, and the captures are regenerable via `scripts/verify-ux.mjs` and `scripts/qa-*.mjs`.)

---

WORKSTREAM 07 — PARTIAL
13 PASS, 12 FIXED, 2 BLOCKED, 3 OPEN
P0/P1/P2/P3 remaining: 0 P0, 0 P1, 2 P2 (LX-1010 first-load LCP gate, LX-1016 deploy-host SPA fallback check), 3 P3 (LX-1011 catalog query pooling, LX-1015 product photography, LX-1017 field CWV not measurable)
FRONTEND STATUS: READY — every functional, responsive and accessibility gate passes; performance caveat documented (LX-1010)
ADMIN STATUS: READY — RBAC, finance, CMS and backup verified; admin CLS 0.13 → 0.08
DEMO STATUS: READY — client-only IndexedDB build is self-consistent and honest about simulated delivery
PRODUCTION STATUS: NOT READY — needs a real backend, the LX-1010 LCP decision and host-side deploy verification

---

## Workstream 08 — Performance & rendering architecture

- Started from the uncommitted WS07 tree and measured before changing anything. A new attribution harness (`scripts/qa-startup.mjs`) plus stage marks (`src/lib/perfStages.ts`, `markStage` in `seed.ts` and `providers.tsx`) turn one page load into an ordered account: FCP → `seed:start`/`seed:end` → `gate:open` (SeedGate) → `shell` → `cards` → `image` → LCP, with the LCP element, JS/image transfer bytes, long tasks and a count of whole-store IndexedDB scans. Five samples per row, every sample printed, slow runs never truncated or retried.
- The critical path is now measured, not guessed: 300-product seeding costs 278–1020 ms cold but only 6–61 ms warm; the aggregated content + store-settings round trip costs 483–810 ms on every row (it can only start after seeding, because the mock API serialises behind it); on data-gated routes the grid then adds 1.3–1.9 s before the largest element exists. Warm loads fetch 9–10 KiB of JS, cold loads 561–570 KiB.
- LX-1011 fixed at root cause: `/catalog`'s two 1000-row count pools were built from differently-shaped param objects, so TanStack hashed them to two keys and the store was scanned three times per screen. They now share one param literal, and a patched `IDBObjectStore.getAll` proves the change deterministically — 3 scans → 2, cold and warm.
- Query work removed rather than moved: `getProducts` and `adminGetProducts` paginated before projecting (they cloned and stripped all ~300 products, then sliced the page — a 1-card home rail projected 300 rows); `getStoreClock` is memoised per instant because `Intl.formatToParts` measured 28.34 ms per 300 calls inside the delivery sweep; search transliteration is memoised by input value so a keystroke no longer re-normalises the catalog (§09).
- Two interaction defects found by the gates and fixed: LX-1018 — `run-e2e`'s dock/banner overlap check compared rects from two different instants and failed on a layout that never existed on screen (frame sampling: 0 overlapped painted frames in 198 vs 1 in 16 montage reads); it now takes one atomic snapshot. LX-1019 — a fast sequence of delivery-filter clicks could be silently dropped because React Router commits the URL inside a transition and the rendered radio lagged it by 223–1191 ms; the radio now shows the pressed value until the URL catches up. LX-1019 reproduced identically on the untouched baseline build, so it is a pre-existing defect, not a WS08 regression.
- No bundle cost and no new dependency: `seed` 67.04 kB, `apiClient` 311.47 kB (identical hash), `index` 273.01 kB before and after. A `seedVerified` fast path was written, measured to grow the seed chunk 65 KiB → 75.5 kB on the critical path, and reverted.
- Final gates on the WS08 source: `tsc` 0, guards 23 rules clean, build 0, `vitest` 25 files / 239 tests, browser E2E PASS, sync 22/22, delivery E2E PASS (full cart → checkout → tracking → invoice → admin funnel), realtime E2E PASS.
- Recorded honestly: the three lab `qa-perf.mjs` runs of this session are printed in full and none is used to claim a speed-up, because the host was saturated (the operator's browser held ~2.2 of 4 cores; FCP reached 4.4 s at a 13 ms TTFB, single LCP samples 10–95 s). Wall-clock LCP is therefore not attributable here; the deterministic metrics are. LX-1010 stays OPEN (the gate is structural and the two levers that would close it are forbidden by the brief: removing `SeedGate` and altering the modelled latency); LX-1011 is FIXED. LX-1015/LX-1016/LX-1017 are untouched and still separate.
- Preservation: no visual, copy, routing, schema, pricing, stock, RBAC or API change. Strings stay in `src/lib/i18n.ts` with hy/ru parity, images stay behind `LumexImage`/`studioImages.ts`, no `any`, `ts-ignore`, `eslint-disable`, skipped test or weakened assertion, and nothing was committed, pushed or deployed. Full detail: `FINAL_QA_LEDGER.md` §10.

---

WORKSTREAM 08 — PARTIAL
LCP: 0/28 PASS measured this session (blocked by host contention — last trustworthy lab run remains WS07's 23/28)
CLS: 28/28 PASS (unchanged; no layout-affecting edit)
INTERACTION: 28/28 PASS in the WS07 reference run; WS08 added one fix for dropped filter clicks (LX-1019)
LX-1010: OPEN — structural (SeedGate + modelled latency), attribution measured, levers forbidden by the brief
LX-1011: FIXED — catalog product-store scans 3 → 2 (deterministic counter), pools share one request
REGRESSIONS: none — tsc 0, guards 23 clean, build 0, vitest 239/239, E2E PASS, sync 22/22, delivery PASS, realtime PASS, bundle byte-identical
REMAINING BLOCKERS: wall-clock LCP/INP not attributable on this host (operator browser ~2.2 of 4 cores); LX-1010 needs an architecture/product decision; LX-1016 host deploy check still forbidden
READY FOR WORKSTREAM 09 — yes, for everything except a trustworthy lab LCP table

---

## Workstream 08A — Visual transformation & CMS control

Implemented directly on top of the WS08 tree: no new dependency, no schema removal, no API contract
change, and no weakened gate. Two content kinds were added additively (`CONTENT_SEED_VERSION 1 → 2`).

### Shipped

- **Hero carousel — content kind `heroSlides`, singleton key `hero-slides`.** `HeroCarousel` renders N
  slides, each with desktop + mobile artwork, hy/ru label-heading-description, primary and optional
  secondary CTA (internal route or `https://`), alignment, text theme, overlay intensity, focal point,
  Asia/Yerevan start/end window, enable flag and explicit order. Image-only slides are valid.
  Behaviour: 6 s autoplay (`autoplayMs`, `0` disables), 600 ms crossfade or horizontal slide, prev/next,
  dot indicators with an active progress bar, touch swipe, `ArrowLeft/ArrowRight/Home/End`, pause on
  hover and focus, pause on `visibilitychange`, full bypass under `prefers-reduced-motion`, all controls
  hidden for a single slide, zero active slides → the existing static `HeroCarouselFallback` (never
  invents a campaign), first slide `priority`, every later slide lazy.
- **Daily offer — content kind `dailyOffer`, singleton key `daily-offer`.** `DailyOfferCard` keeps the
  premium photographic card: discount label, localized heading, live price + crossed-out previous price,
  real availability, CTA, and a H/M/S countdown that renders only when a genuine `endsAt` exists
  (`product.discount.endsAt` or the offer window). Modes: `manual` (admin-selected product), `auto`
  (highest live discount, one shared `AUTO_OFFER_PARAMS` in `src/lib/offerSource.ts` used by both the
  homepage and the admin preview), `hidden` (the carousel expands to 12/12). No price is ever stored in
  the CMS — the card always goes through `resolveProductPricing`.
- **Multiple scheduled offers, deterministic conflicts.** `DailyOfferContent.scheduled[]` entries are
  filtered by `enabled` + Yerevan window, then ordered by `priority` desc → later `startsAt` → list
  position; the winner is merged over the base record and still passes the base window and `hidden`
  checks (`resolveDailyOffer()` in `src/services/mockApiContent.ts`).
- **Admin editors reuse storefront components instead of duplicating them.** `HeroSlidesEditor` shows a
  live `HeroCarousel` preview (desktop/mobile toggle via the new `forceMobile` prop, autoplay off);
  `DailyOfferEditor` shows the real `DailyOfferCard`. Both mount inside the existing
  `ContentEditorShell`, so draft/save, schedule, publish, unpublish, versions and revert, audit logging,
  central query invalidation and cross-tab sync are inherited rather than re-implemented.
- **Reusable admin fields.** `SelectField`, `DateTimeField` (Yerevan UTC+4 round-trip + window
  validation), `MediaPickerField` (library search, 2 MB upload through `useCreateMediaAsset`,
  replace/clear), `ProductPickerField` (name/SKU search across `status:'all'` plus a rail of live
  discounted products for "select an existing valid promotion"), and `ItemShell` gained duplicate +
  confirm-before-remove.
- **Product card, category tiles, header.** Single restrained brand label, borderless card with a
  hairline ring, larger photographic mat, token discount pill, circular wishlist/compare controls,
  bottom-aligned price + 44 px ATC, 300 ms hover language; category tiles now use a softer token scrim,
  a larger title, a 36 px arrow affordance and an artwork-free fallback (Lucide `Wrench`) instead of
  borrowing another category's photo; header keeps its sticky elevation but moves to the deeper
  `emerald-800` catalog pill and a lighter search field. Full contract: `DESIGN_SYSTEM.md` §7.
- **Navigation to the new screens** (both under the existing `content.merchandising` capability):
  `Admin → Content → Merchandising → Slider` (`/admin/content/slider`) and
  `Admin → Content → Merchandising → Daily offer` (`/admin/content/daily-offer`); shared artwork lives in
  `Admin → Content → Media library` (`/admin/content/media`).
- **i18n.** All new admin and storefront strings are in `src/lib/i18n.ts` with hy/ru parity
  (`cms.hero.*`, `cms.offer.*`, `cms.mediaPicker.*`, `cms.productPicker.*`, `cms.option.*`,
  `home.carousel.*`, `home.offer.*`).

### Gates run this session

| Gate | Result |
| :--- | :--- |
| `npx tsc --noEmit -p tsconfig.json` | exit 0 |
| `node scripts/check-guards.mjs` | PASS — 23 hygiene & token rules clean (two regressions it caught in the new code were fixed: a `rounded-pill` and interpolated `rgba()` scrims, now token gradients) |
| `npx vitest run` | 25 files / 239 tests passed (includes `i18nKeys` parity and `contentRules`) |

### Deferred verification (not run this session)

- Browser matrix: `scripts/verify-ux.mjs` (axe at 390/1440) and `scripts/test-responsive.mjs`
  (320–2560) were not re-run after the WS08A edits, so the new carousel, offer card, product card and
  category tiles have **no axe or overflow evidence yet**. Static review only: inactive slides are
  `aria-hidden` *and* removed from the tab order, every control is a real button with an accessible
  name, and no new `100vh`/arbitrary colour was introduced.
- Runtime E2E (`run-e2e`, `run-sync-e2e`, `run-delivery-e2e`, `run-realtime-e2e`) and a production build
  were not executed, per the workstream's execution mode.
- CMS walk-through of the two new editors (create → duplicate → reorder → schedule → publish → revert,
  in two tabs) is manual and still open.
- Real-network LCP for the carousel first slide and for the daily offer card is unmeasured; only the
  eager/lazy split is implemented.

### Remaining assets

- Hero slide photography: desktop `2400×1100`, separate mobile `1080×1350` — one distinct campaign
  image per slide. The CMS ships with no campaign slides, so the storefront currently renders the static
  fallback until an admin uploads artwork.
- Daily-offer photography: `1200×900` product-led studio shot (optional; the product image is used when
  empty).
- Category artwork: only six bundled studio photographs exist for fifteen category slugs, so several
  tiles still share a picture. Each category needs its own `1200×900` (`4:3`) image uploaded through the
  media library to satisfy "category-specific photography".

## Content transformation — source review pass

- Re-audited the customer-facing copy against the Armenian/Russian content brief. The bulk of the
  workstream is already in place and consistent: retail terminology in `src/lib/i18n.ts` (nav,
  product-page labels, availability statuses, cart/checkout, account/support, error & success toasts),
  homepage blocks and the six bilingual campaign defaults in `src/services/contentSeed.ts`, professional
  product naming and structured descriptions in `src/services/seed.ts`, category names/introductions in
  `src/services/catalogSeedData.mjs`, the About page, and the §14 delivery/payment/returns/warranty copy
  in `src/lib/legalContent.ts`. The versioned, idempotent, non-destructive content migration (untouched
  legacy defaults refreshed, admin-edited content preserved, never resets IndexedDB) is wired into both
  `seed.ts` and `contentSeed.ts`.
- Only change made this pass: `nav.searchPlaceholder` broadened from "tool / инструмент" to the generic
  "product / ապրանք · товар" (hy + ru) so the header search reflects the full assortment, not just tools.
- FAQ (§15) expanded from 6 to 10 bilingual Q&A in `trust.faqItems` — added availability check, discount-code
  application, order tracking, and change/cancel — each answer grounded only in existing functionality
  (StockBadge + back-in-stock email, coupon field in cart/checkout, `/track-order`, pre-processing cancel).
- Newsletter copy (§16): `trust.newsletterDesc` reworded (hy + ru) to drop the unsupported send-cadence
  promise ("once a month / не чаще раза в месяц"), which the demo does not enforce (§01: no unsupported claims).
- Verified already-correct and left untouched: §03 terminology, §04 homepage headings
  (`Գնումներ ըստ բաժինների / Մեր ընտրանին / Ընտրեք ըստ բրենդի / Ձեզ կարող է հետաքրքրել / Վերջերս դիտած ապրանքներ`),
  §05 six campaign defaults, §09 availability statuses, §10 empty-search copy, §11 empty-cart, §12 chat copy,
  §13 About, §14 `legalContent.ts`, §17 error toasts.
- Left untouched: `nav.deliveryNote` (a Yerevan 1–2 day / free-over-50 000 ֏ claim that matches the default
  config) was **not** removed despite no literal `t()` reference — i18n keys reach `t()` through
  runtime-composed and data-driven paths a static scan cannot see. No admin-authored or historical content
  was overwritten; no keys, routes, prices or specs changed.
- Gates run this pass: `npx vitest run src/lib/__tests__/i18nKeys.test.ts` → 3 passed (hy↔ru parity holds with
  the +4 FAQ rows); `node scripts/check-guards.mjs` → PASS, 23 rules clean.

## Content rewrite — second pass (Phases A–D)

- Phase A (storefront identity): homepage hero / banner / categories / featured / "why" blocks, the About
  article, all 20 category introductions and the four live campaign defaults rewritten in hy + ru. Four
  additional campaign concepts (renovation, plumbing, kitchen, bathroom) stay unpublished drafts (`enabled: false`, empty artwork) because no
  matching assortment or photography exists yet.
- Phase B (catalog): product titles stay derived from brand + model + spec; every generated description now
  adds a per-category "selection advice" paragraph plus a warranty / country sentence built from the specs
  already stored on the product — no invented data. 20 `CATEGORY_SELECTION_ADVICE` entries feed 300
  products across 20 categories.
- Migration: `CURRENT_SEED_VERSION` 13 → 14. Product copy is rewritten only when the stored description is
  byte-identical to the frozen legacy builder (`buildLegacySeedProductDescription`), so admin-edited text,
  prices, stock, images and variant labels survive; the old boilerplate branch is retained.
- Phase C (support, interface, SEO): FAQ 10 → 27 bilingual items in 5 topic groups, rendered with optional
  group headings in `FaqPage` (flat CMS articles keep rendering unchanged); hero, search, catalog, category,
  brand, product, wishlist, compare, newsletter and empty-state copy rewritten; SEO descriptions kept inside
  the 155-character meta limit enforced by `seo.ts`; hreflang / OG / JSON-LD plumbing untouched.
- Phase D (parity + coverage): 2 609 leaf keys per locale with identical key sets, 5 arrays / 49 array items
  per locale, 71 604 hy vs 67 746 ru characters of UI copy. `i18nKeys.test.ts` 3/3, `npx tsc --noEmit` 0,
  `check-guards` PASS (23 rules).

Note: `src/lib/i18n.ts` was rolled back once by an external buffer overwrite during this pass; every edit was
re-applied and re-verified by grep plus the key-parity test afterwards.

## Catalog filters — delivery dimension removed

- The catalog sidebar no longer filters by delivery. Gone: the delivery-speed radios, «pickup today»,
  «free shipping», «on order» checkboxes, the region selector and the chips they generated. The URL state
  (`delivery`, `pickupToday`, `freeShipping`, `onOrder`, `region`), the extra 1000-row pool that fed the
  facet badges and `activeFilterCount` entries went with them; `useProductFilters` now carries only
  category / brand / spec / price / availability / discounted.
- «In stock» survives as its own **availability** group (`catalog.filters.availability`, hy + ru) with a
  count from the same facet pool, instead of living inside the delivery group under a second label.
- `api.getProducts` keeps accepting the delivery params and `sort: 'delivery_asc'` for backend
  compatibility — the storefront simply stops sending them, so old bookmarked links render the full grid.
  Card promise chips, product-page block, cart/checkout and the «fastest delivery» sort are untouched.
- Docs and harness updated: `docs/DELIVERY.md` §6, `docs/API_CONTRACT.md` §3.A, `docs/SYNC_MATRIX.md` rows
  4/15/17/18, and `scripts/run-delivery-e2e.mjs` scenario 1 + the mobile sheet check now assert the absence
  of the facet and that stale `?delivery=` links do not narrow results.
- Gates: `npx tsc --noEmit` 0, `node scripts/check-guards.mjs` PASS (23 rules), `i18nKeys.test.ts` 3/3.

## Promotion acceptance — regression repair + 18 browser scenarios

Both reported test failures were assertion-side; the implementations were already correct against their
contracts, so no pricing rule, permission, audit trail, typed event, invalidation path or order snapshot
changed. One real application defect and one projection change came out of the browser pass.

- `mockApi.test.ts:121` protected **fresh initialization**, not migration, and its literal `12` was simply stale.
  It now reads the authoritative `CURRENT_SEED_VERSION` (exported from `src/services/seed.ts`, still 14) and
  independently asserts the initialized result (`PG-1001` → `LX-1001`, `nextOrderNumber >= 10051`, session intact).
  Migration coverage moved into its own explicit `LEGACY_SEED_VERSION = 7` fixture that edits a product
  description, a category name, store settings (`freeShippingThreshold: 61000`) and an order before upgrading, then
  proves every edited record survives and that a second `ensureSeeded()` is a no-op.
- `syncDerived.test.ts:64` compared a rolling 30×24 h window against KPIs that `docs/API_CONTRACT.md` §E1 and the
  «Վաճառք (30 օր)» / «Заказы (30 дн.)» labels define as 30 **store-calendar** days. `adminGetStats` was left
  untouched; the test now freezes `Date` (fake timers, `toFake: ['Date']`, only) at `2026-05-15T08:00Z` and writes
  fixtures at `2026-04-15T19:59:59.999Z` / `20:00:00.000Z` / `20:00:00.001Z` (the 00:00 Asia/Yerevan edge of the
  30-key period) plus a later-today order that a rolling window would exclude, and recomputes revenue, order
  counts and the preceding equal-length period independently by whole Yerevan date keys.
- Browser pass: `node scripts/qa-promotions.mjs` (Playwright against `vite preview` on a disposable profile, wiped
  IndexedDB, simulated checkout) ran all 18 scenarios in one chain on a seeded 100 000 AMD retail product
  (`LX-1271`, qty 1, no VIP tier): 20 % product campaign → 80 000, overlapping 30 % category campaign → 70 000,
  and every scenario asserts the sequential 56 000 result is absent.

One line per scenario, from the record run (`SUMMARY 01:PASS … 18:PASS (18/18)`, exit 0):

- 01 draft product promotion keeps the public base price — **FIXED**: `PromotionEditor` re-seeded its form on every
  parent re-render (query resolutions + the 30 s lifecycle tick), wiping the drafted value before save; it now seeds
  once per dialog session and fills an untouched special-price default when product data arrives late. Evidence:
  `draft storefront price: expected=100000 observed=100000`, `draft discount percent: expected=0`, row shows `-20%`.
- 02 activation shows discounted price and badge — **FIXED** (same editor defect): `active switch flipped on:
  false->true`, `active storefront price: expected=80000 observed=80000`, struck base `100000`, badge `-20%` in the
  price block.
- 03 unrelated product-editor save keeps campaign id, status, dates and value — **PASS**, no implementation change:
  `campaignId survives: expected=promo-1796852710832`, `discount value survives: expected=25`, `unrelated field
  written: QA-UNRELATED-1`, `storefront price after unrelated save: expected=75000`.
- 04 pause restores the public base price — **FIXED**, the run's one real app defect: the row was clickable while
  `productsQuery` held zero items, so `membersOf` resolved nothing, zero writes were issued and `runAction` still
  toasted success (proved by an in-page IndexedDB trace: `writes: []`, `late writes: []`, feedback
  `success:Ակցիան դադարեցվեց`). `PromotionsPage.membersOf` now falls back to the record's own ids and terms, and
  `usePromotionAction` throws `ApiError(409, 'PROMOTION_NOT_APPLIED')` when nothing was applied. Evidence: attempt 1
  `[Դադարեցնել]` → `tx: products+stockMovements+auditLogs+suppliers+purchases`, `put products {key: prod-271,
  active: false}`, `paused storefront price: expected=100000 observed=100000`, `0 badges`.
- 05 resume brings the discount back exactly once — **FIXED** (same root cause): `resumed storefront price:
  expected=75000 observed=75000`, `exactly one -25% badge in the buy box: expected=1 observed=1`.
- 06 expiry across a real deadline on an open tab, then on focus return — **FIXED**: new
  `src/hooks/usePromotionExpiry.ts` (`usePromotionExpiryTick`) wired into `ProductPage` re-renders once at the
  campaign deadline. Evidence: `open tab: price before expiry=75000 (-25%), after expiry=100000 (-0%)`, `price once
  the tab regains focus: expected=100000`, `badge cleared after focus: expected=0`.
- 07 remaining price and badge after expiry, with and without a second rule — **PASS**: `lowest price wins while both
  rules are live: 75000`, `remaining price from the second rule: 90000`, `remaining badge: 10`, `price with no
  remaining promotion: 100000`, `no badge: 0`.
- 08 overlap warning names the rule that actually wins — **PASS**, no change: `conflict badge on the losing product
  row: >0`, `warning states the winning price of the category rule: 70 000`.
- 09 winning storefront price plus the coupon case — **PASS**: `lowest-price winner: 70000`, `never applied
  sequentially: not 56000`, `badge follows the winning rule: 30`, coupon `subtotal is the promoted price: 70000`,
  `5% off the promoted subtotal: 3500`, `coupon total: 66500`, `never applies to the 100 000 base: not 5000`.
- 10 Daily Offer linked to the campaign — **PASS**: manual product wins over the fallback, `countdown prints a live
  deadline as HH:MM:SS` and `ticks down on the open page`, fallback takes over (`/product/gardena-air-compressors-271`),
  `offer price comes from the pricing engine: 70000`, `no countdown printed when it is switched off: null` with the
  price still `70000`, `an expired offer window removes the card: 0` while `the campaign outlives the offer window:
  70000`, clearing the schedule restores the card.
- 11 linked banner badge, expiry and contradictory hand-authored copy — **PASS**: `banner badge is derived from the
  winning campaign, not from the copy: expected=-30%` while `the stale hand-written figure is still in the banner copy:
  25% present`; both Armenian editor warnings fire (unlinked manual percentage, then manual percentage vs automatic
  discount); `discount badge gone after expiry without a reload: 0` rides the scenario-06 tick.
- 12 cart unit price and line total across PDP, drawer and cart page — **PASS**: `80000` on all three, cart page
  `subtotal` and `total` `80000`, `no sequential 56 000 anywhere on the cart page`, qty 2 → `unit price unchanged:
  80000`, `line total follows the quantity: 160000`.
- 13 promotion change with a populated cart — **PASS**: `cart still holds the old price before the change: 80000`,
  customer notice `Գինը փոխվել է (80 000 ֏ → 75 000 ֏)` with both figures, `never quotes a sequential price: not
  56000`, `line total follows the new campaign: 75000`, notice dismissable and `price kept after dismissing: 75000`.
- 14 simulated checkout reconciled against confirmation and invoice — **PASS** (after a harness fixture bug: a
  nine-digit `+374` number, which the app's `phoneSchema` correctly rejected): `checkout: line=75000 subtotal=75000
  shipping=0 total=75000`, confirmation unit/line/subtotal/total all `75000`, invoice `quantity: 1`, unit, line,
  subtotal, `shipping: 0` and `grand total: 75000`.
- 15 a later campaign change never rewrites the completed order — **PASS**: `storefront follows the changed campaign:
  90000`, `the campaign really moved to 10%`, while `confirmation keeps the ordered price snapshot: 75000`,
  `confirmation total was not repriced: not 90000`, `invoice keeps the ordered price snapshot: 75000`.
- 16 reload persistence and legacy URL redirects — **PASS**: `campaign reloaded with its saved value: -10%`, banner
  link `prod-271`, `daily offer record still published: published`, fallback `prod-271`, `storefront state after a
  reload: 90000`, `/admin/discounts → active`, `/admin/promo-rules → category`.
- 17 cross-tab change without a refresh — **PASS**: two tabs on one disposable IndexedDB, `second tab shows the new
  price with no user action: expected=85000 observed=85000`, `the second tab was never reloaded or navigated:
  expected=1 observed=1`.
- 18 manager sign-in — **FIXED**: `toAdminProduct` reported hidden money fields as real-looking zeros for a manager;
  `cost`, `markupPercent`, `margin` and `marginPercent` are now **absent** from the projection (the stored row keeps
  its cost, so this is a projection, not a deletion). Evidence: `admin sees the cost field: 1` / `manager: absent`,
  `cost field is not rendered: expected=0 observed=0`, no margin KPI for a manager, permitted actions work
  (`manager pause: 100000`, `manager resume: 85000`, each with a full write trace and an `auditLogs` put), and the
  manager-facing API response is asserted key-by-key by the `hiddenMoneyKeys` checks in `mockApi.test.ts`.
- `Money` gained `data-amd` and `PriceBlock` gained `data-testid` / `data-price` / `data-original-price` /
  `data-discount-percent` so the harness reads exact figures instead of re-parsing formatted text; no rendering or
  pricing behavior changed. No new `src/lib/i18n.ts` strings were needed — the lifecycle toasts, the price-change
  notice and both banner warnings already existed in hy + ru, and `i18nKeys.test.ts` 3/3 keeps parity.
- Gates after the last change: `npx tsc --noEmit` exit 0 (no diagnostics); `node scripts/check-guards.mjs` exit 0 —
  `check:guards PASS — 23 hygiene & token rules clean across src/`; `npx vitest run` exit 0 — **283 passed (283)
  across 27 files**, 156.93 s, including `pricing.test.ts` 12 and `promotions.test.ts` 15 (the 27 focused pricing /
  promotion cases). Browser scenarios verified: **18/18**.
- Left for the owner: nothing was committed, pushed or deployed. New untracked file `scripts/qa-promotions.mjs` is the
  promotion harness; all other temporary probes, screenshots and run logs were deleted.

## V9 — CMS, media & communication on the real backend

**Scope.** Complete the existing Workstream-2 CMS, the media library and the
communication pack against the Laravel backend. Nothing was rebuilt: the client content
model, keys, lifecycle, fallback chain, admin navigation and design system are the ones
already in the repository, and the demo (IndexedDB) path is untouched.

### Server (additive)

- `2026_12_17_005000_create_content_and_media_tables` +
  `2026_12_17_006000_create_communication_tables`: `content_records`, `media_assets`,
  `chat_conversations`, `chat_messages`, `notification_preferences`,
  `notification_templates`, `in_app_notifications`, `outbox_messages`. Conversations,
  messages and notifications are uuid-addressed; `down()` drops exactly these tables in
  FK-safe order.
- Enums: `ContentKind` (13, camelCase — the client's own vocabulary), `ContentStatus`
  (`isEffective` mirrors `isPubliclyEffective`, half-open window), `ChatConversationStatus`,
  `ChatSenderRole`, `NotificationChannel` (email, sms), `NotificationEventGroup` (five),
  `NotificationTemplateKey`, `OutboxStatus` (queued, sent, failed), `InAppNotificationType`.
- `Services/Content/`: `ContentEngine` (single write path, per-kind capability,
  `expectedVersion`, `history` ≤ 20, revert-as-new-version), `SiteContentAssembler`
  (the public aggregate), `ContentDocumentValidator`, `MediaReferences`,
  `ContentCompletenessChecker` (+ `missing_alt`, `broken_link`), `MediaLibrary`
  (master + WebP derivative via GD, generated paths, folders, privacy, usage-guarded
  delete). `Support/SiteContentCache` — one versioned key, bumped after commit.
- `Services/Communication/`: `ChatEngine` + `ChatAccess` (binding cookie, ownership,
  per-visitor budget), `NotificationCenter`, `Outbox`, `Preferences`, `TemplateRenderer`,
  `Templates`, `OrderNotifications`, `WorkingHours`, `PlainText`.
- Events `ContentEvent` / `ChatEvent` / `NotificationEvent` (after commit, typed
  payloads), listeners `RecordContentAudit` / `RecordChatAudit` /
  `NotifyCustomerOnOrderChange`, job `DeliverOutboxMessage`, command
  `lumex:deliver-outbox` scheduled every five minutes, `Mail/OutboxMail` +
  `resources/views/mail/outbox.blade.php`.
- Routes: public `GET /site/content`, `/chat/**`, `/notifications/**`; account
  `GET|PUT /account/notification-preferences`; admin `/admin/content/**`,
  `/admin/media/**`, `/admin/chat/**`, `/admin/outbox/**`,
  `/admin/notification-templates/**`. Permissions: the twelve kind grants mirrored from
  `KIND_CAPABILITY` (`content.siteInfo`, `navigation`, `homeBuilder`, `banners`,
  `announcement`, `benefits`, `cta`, `faq`, `pages`, `legal`, `seo`, `merchandising`) plus
  `content.media`, `chats` and `outbox`.
- Seeders: `ContentDefaultsSeeder` (insert-if-missing → 21 records, 12 media assets) and
  `NotificationTemplatesSeeder` (13 hy/ru keys), fed by
  `client/scripts/export-content-seed.mts` and `export-notification-templates.mts`.

### Client

- Four http modules + four transport selectors: `content(.Transport)`, `media(.Transport)`,
  `chat(.Transport)`, `notification(.Transport)`. Each exposes `isBackend()`; backend-only
  primitives reject with `501 NOT_IMPLEMENTED … requires VITE_API_TRANSPORT=http` offline,
  and `contentTransport.asMissing()` maps `404 NOT_FOUND` to `null`/`[]`.
- `ordersTransport.rawAdminListOrders` + `queryKeys.admin.commerceOps.orderDirectory`: the
  chat order link stores the server's numeric order id while `adminGetOrders` normalizes it
  away into the display number, so the picker reads the raw projection under its own key
  (sharing `admin.ordersList` would let one reader cast the other's rows).
- `ReverbTransport` (Pusher protocol) selected by `VITE_REALTIME_TRANSPORT=reverb`, or by
  `VITE_API_TRANSPORT=http` when unset, and only when `VITE_REVERB_APP_KEY` exists.
- Admin screens wired, no duplicates: `ContentHubPage`, `ContentEditorPage`,
  `ContentPagesPage`, `MediaLibraryPage`, `ChatsPage`, `OutboxPage` (plus the existing
  `/admin/notifications`, `LiveChatWidget`, `FloatingContactWidget`, `NotificationBell`).
  None of the six imports `mockApi` or IndexedDB.
- Storefront: `HomePage` (block-driven), `HeroCarousel`, `HomeBelowFold`, `DailyOfferCard`
  (money only from `useAuthoritativePriceCard` — no second promotion system), `FaqPage`
  (+ JSON-LD), legal/contact/CMS pages, `useMediaUrl`, `usePageSeo`, `useSeoDefaults`.

### Two real defects found and fixed

1. **MySQL rejected the migration the sqlite suite had approved.**
   `$t->json('history')->default('[]')` is SQLSTATE 42000 / 1101 on MySQL — the dev
   database 500'd on `GET /api/v1/site/content` (`Table 'lumex.content_records' doesn't
   exist` → `1101`) while every test passed. The default is removed; the column stays
   NOT NULL because all three writers pass `[]` and every reader uses `?? []`. An
   intermediate `protected $attributes = ['history' => []]` on the model threw
   `TypeError: json_decode(): Argument #1 ($json) must be of type string, array given`
   (a raw attribute default bypasses the `array` cast) and was reverted, so the migration
   file matches the schema that was already applied — no drift, no ALTER.
2. **The chat order picker would have sent the wrong id.** `normalizeOrder` maps
   `id: raw.orderNumber || raw.id`, so the client `Order.id` is the display number while
   `AdminChatUpdateRequest` requires `/^\d{1,20}$/` and `ChatEngine` does
   `Order::whereKey((int)…)`. Fixed by the raw directory read above; the handler is typed
   `BackendOrder` and rows render `orderNumber` + status + date (the list projection
   carries no address).

### Gates (actual output)

- Server: V9-filtered **43 passed / 687 assertions** (`ContentContractTest` 10,
  `ChatContractTest` 9, `NotificationContractTest` 24); full suite **189 passed / 1571
  assertions**; `./vendor/bin/pint --test` clean.
- Client: `npx tsc --noEmit` clean; `node scripts/check-guards.mjs` —
  `check:guards PASS — 29 hygiene & token rules clean across src/`; `npx vitest run`
  **416 passed / 48 files** (54.26 s), including the two new V9 files
  (`v9TransportIsolation.test.ts` 5, `v9BackendMediaUpload.test.ts` 3) and
  `i18nKeys.test.ts` 3/3 (hy/ru parity + usage coverage for the nine new
  `comm.chatsAdmin.*` keys).
- Live: both V9 migrations applied to the dev MySQL database (additive only), seeders run,
  `GET /api/v1/site/content` → **200**, 90,239 bytes, all 15 keys — 9 home blocks,
  5 hero slides, 9 pages, 19 FAQ items in 5 categories, 12 media URLs,
  `dailyOffer.enabled=true mode=auto`, `banners: 0` (parity with the client demo seed);
  a media file serves `200 image/webp`, 57,644 bytes.

### Blockers / left for the owner

- **Product-catalogue images are the one surface V9 cannot wire**: the client has no
  backend product transport (the `api` facade spreads the demo catalogue; only categories
  are overridden), so `AdminProductMediaController` uploads and the PDP gallery still read
  the demo catalogue. Migrating the V3 catalogue slice is a separate phase.
- `client/.env` still runs `VITE_API_TRANSPORT=mock` — preserved, not changed. Switching it
  to `http` is the owner's call; the backend is live and verified.
- The dev database still has the V8.3 finance/treasury migrations (004000–004800) pending;
  they are additive and out of V9 scope, so they were not run.
- No browser (Playwright) evidence for the six admin routes; no Chromium build in this
  environment. `server/docs/openapi.yaml` still documents only the health endpoints.
- SMS has no gateway configured, so that channel is covered only by the test proving it
  fails instead of reporting a delivery.
- Nothing was committed, pushed or deployed; no new branches; no destructive database
  operation. 107 paths are modified or untracked, including unrelated local changes that
  were preserved.
