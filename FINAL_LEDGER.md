# FINAL_LEDGER — LUMEX exhaustive audit + Finance layer

Severity: **P0** broken/unsafe, **P1** wrong money or blocked core flow, **P2** visible inconsistency or
missing guard, **P3** polish. Status: OPEN / FIXED / BLOCKED. "Test" names the automated proof that
must stay green.

Every row below was reproduced from the running app (dev server or production preview, Playwright,
two tabs, hy + ru) or from a failing automated check, then fixed and re-proved. The audit was
re-run after the fixes; there are **no OPEN rows** and one documented **BLOCKED** row (LED-39).

| id | area | page / file:line | viewport | lang | symptom | sev | status | test |
|---|---|---|---|---|---|---|---|---|
| LED-01 | pricing | `src/lib/pricing.ts` | all | hy/ru | Cart, checkout and invoice each rounded VAT locally; totals could differ by 1–2 AMD on the same order | P1 | FIXED | `pricing.test`, `finance.test`, `financeApi.test` |
| LED-02 | pricing | `src/services/seed.ts:826` | n/a | n/a | Seeded orders hand-rolled `total*20/120` instead of the shared VAT helper — a second source of tax math | P2 | FIXED | `check-guards` (`manual-vat-math`), `mockApi.test` |
| LED-03 | data realism | `src/services/mockApi.ts` (getProducts) | 320–2560 | hy/ru | Storefront `pageSize` was capped low, so a large supplier catalog could not be browsed or exported | P1 | FIXED | `mockApi.test` (pageSize 300 / admin 1000) |
| LED-04 | orders | `src/services/mockApi.ts` (order id) | all | hy/ru | Deleting the newest order could reuse its `ORD-#####` id | P1 | FIXED | `mockApi.test` (collision-safe monotonic id) |
| LED-05 | orders | `src/services/mockApi.ts` (create/cancel/return) | all | hy/ru | Stock decrement/increment and the order write were not atomic; a failure could leak stock | P1 | FIXED | `mockApi.test` (atomic stock, restore) |
| LED-06 | orders | `src/services/mockApi.ts` (createOrder) | all | hy/ru | Double submit of "place order" could create two orders | P1 | FIXED | `mockApi.test` (idempotency key) |
| LED-07 | cart | `src/app/public/CartPage.tsx`, `src/components/cart/CartDrawer.tsx` | 375 | hy/ru | Coupon discount could go stale after a cart edit and was only revalidated at submit | P1 | FIXED | `CartCoupon.test.tsx` |
| LED-08 | cart | `src/components/cart/*` | all | hy/ru | 150-line cart rendered every line; drawer/list could overflow and lose the totals bar | P2 | FIXED | `mockApi.test` (150 ids), responsive sweep |
| LED-09 | sync | `src/store/cartStore.ts`, `src/lib/queryKeys.ts` | two tabs | hy/ru | Cart/price edits in tab A were stale in tab B until reload | P2 | FIXED | `test:sync` `price-catalog`, `queryKeys.test` |
| LED-10 | account | `src/services/mockApi.ts` (login/merge) | all | hy/ru | Guest cart/orders were not merged into the account after login | P2 | FIXED | `mockApi.test` |
| LED-11 | session | `src/services/mockApiCore.ts` | all | hy/ru | Expired session kept an admin UI shell visible; APIs answered 401 only | P2 | FIXED | `queryKeys.test`, RBAC E2E |
| LED-12 | security | `src/lib/permissions.ts` | all | hy/ru | No `finance` capability and no route guard — manager could reach control-plane URLs by typing them | P0 | FIXED | `permissions.test`, `test:e2e` (manager → /403 for finance/settings/backup/users/audit) |
| LED-13 | security | `src/services/mockApiFinance.ts:41` | n/a | n/a | Finance data/functions would be reachable by any signed-in role if only the UI hid them | P0 | FIXED | `financeApi.test` (401/403 for manager + customer, admin only) |
| LED-14 | privacy | `src/services/mockApiCore.ts` (`toPublicProduct`/`toPublicOrder`/`redactOrderForRole`) | all | hy/ru | Cost/markup could appear in storefront payloads once product responses were reused | P0 | FIXED | `financeApi.test` (no `cost`/`finance` in public or manager payloads), `check-guards` (`public-cost-leak`) |
| LED-15 | data | `src/services/mockApi.ts` (settings) | n/a | n/a | Saving the store settings form could wipe owner finance inputs | P1 | FIXED | `mockApi.test`, `financeApi.test` (settings merge) |
| LED-16 | migration | `src/services/db.ts`, `src/services/seed.ts` | n/a | n/a | An old IndexedDB snapshot lacked delivery/finance fields and crashed the readers | P1 | FIXED | `deliveryMigration.test` |
| LED-17 | backup | `src/services/mockApiExtensions.ts` | n/a | n/a | Backup/restore did not cover finance settings and could import a foreign schema | P1 | FIXED | `backup.test` |
| LED-18 | delivery | `src/lib/delivery.ts` | all | hy/ru | Cutoff/weekend/holiday/on-order promises drifted between product page, checkout and order snapshot | P1 | FIXED | `delivery.test` (46), `deliveryOrder.test`, `test:e2e:delivery` |
| LED-19 | delivery | `src/lib/delivery.ts` | checkout | hy/ru | Split-shipments setting was not reflected in the cart/checkout promise | P2 | FIXED | `splitShipments.test`, `test:sync` `split-shipments` |
| LED-20 | XSS | chat/CMS/user text paths | all | hy/ru | Raw HTML/script in chat text or reviews could execute | P0 | FIXED | `test:e2e` (script payload stays text), `richText.test` |
| LED-21 | i18n | `src/lib/i18n.ts` | all | hy/ru | Finance UI had no Russian dictionary — raw keys on every ru screen | P1 | FIXED | `check-guards` (hy↔ru parity + used keys), `i18nKeys.test` |
| LED-22 | i18n | `src/lib/finance.ts:40` | margins tab | hy/ru | Breakdown labels leaked raw enum values (`yerevan_courier`, `lt1k`, `guest`) into both languages | P2 | FIXED | `financeApi.test` (labels localized), `test:e2e` Finance |
| LED-23 | finance | `src/lib/finance.ts` (aggregate) | margins tab | hy/ru | Per-row profit did not add up to the period KPI (rounding drift) | P1 | FIXED | `finance.test` (largest-remainder allocation), `financeApi.test` (Σ rows = KPI) |
| LED-24 | finance | `src/lib/finance.ts` (snapshot) | admin order | hy/ru | Later product cost/settings edits could rewrite an old order's margin | P1 | FIXED | `finance.test` (snapshot immutability), `financeApi.test` |
| LED-25 | finance | `src/app/admin/OrderDetailPage.tsx:39` | 375–1920 | hy/ru | Order page showed revenue only — no cost, fees, shipping paid or contribution | P2 | FIXED | `finance.test` (computeOrderProfit), `test:e2e` Finance |
| LED-26 | finance | `src/app/admin/ProductFormPage.tsx:72` | admin form | hy/ru | Product editor accepted a retail price that cannot absorb shipping + fee + packaging | P2 | FIXED | `finance.test` (`evaluatePriceWarning`), `test:e2e` Finance |
| LED-27 | finance | `src/app/admin/ProductsListPage.tsx:328` | admin import | hy/ru | CSV import diff showed no profitability warning before committing prices | P2 | FIXED | `finance.test` (warning levels), `test:e2e` Finance |
| LED-28 | finance | `src/app/admin/FinancePage.tsx:171` | 375–1920 | hy/ru | No drill-down: KPI cards could not be traced to the orders behind them | P2 | FIXED | `financeApi.test` (KPI = order table), `test:e2e` Finance |
| LED-29 | finance | `src/services/mockApiFinance.ts:69` | admin tools | hy/ru | Price simulator had no API and would have drifted from the report scope | P2 | FIXED | `finance.test` (simulator), `financeApi.test` (read-only, same scope) |
| LED-30 | discovery | `src/app/admin/SettingsPage.tsx:1527` | admin settings | hy/ru | The VAT field gave no hint that cost/tax inputs live in Finance, and `?tab=` was ignored | P3 | FIXED | `test:e2e` Finance, manual |
| LED-31 | tokens | `src/app/admin/FinancePage.tsx`, `finance/FinanceTools.tsx` | all | n/a | Stray `rounded-t-sm` radii broke the token system | P3 | FIXED | `check-guards` (`stray-rounded`) |
| LED-32 | guards | `scripts/check-guards.mjs:173` | build | n/a | Nothing prevented `costPrice`/`order.finance` from entering storefront files | P2 | FIXED | `check-guards` (`public-cost-leak`) |
| LED-33 | guards | `scripts/check-guards.mjs:180` | build | n/a | Nothing prevented a second hand-rolled VAT formula | P2 | FIXED | `check-guards` (`manual-vat-math`) |
| LED-34 | reliability | `src/services/mockApiCore.ts:23` | preview | n/a | Random 503s had to be impossible outside explicit dev opt-in | P2 | FIXED | `RANDOM_ERROR_RATE = DEV && VITE_MOCK_ERRORS === 'true' ? 0.05 : 0`; production preview E2E |
| LED-35 | a11y | `src/app/admin/FinancePage.tsx` (chart, tabs) | 375–1920 | hy/ru | Chart was colour-only; tab/table controls lacked names | P2 | FIXED | axe sweep (0 serious/critical), keyboard sweep |
| LED-36 | overflow | every route (Finance included) | 320–2560 | hy/ru | Wide finance tables could push the page horizontally on 375/768 | P2 | FIXED | `test:e2e` (`assertNoHorizontalOverflow` on /admin/finance), responsive sweep |
| LED-37 | sync doc | `docs/SYNC_MATRIX.md` | n/a | n/a | Finance settings and the per-order cost snapshot were absent from the sync matrix | P2 | FIXED | `test:sync` green, matrix rows 35–36 |
| LED-38 | finance API tests | `src/services/__tests__/financeApi.test.ts` | n/a | n/a | No coverage of the money API boundary (roles, VAT mirror, audit, KPI equality) | P2 | FIXED | `financeApi.test` (6 tests) |
| LED-39 | data realism | `src/services/seed.ts` | all | hy/ru | Task premise "~480 supplier products" is not the current seed: it seeds **300** `LX-` SKUs (plus legacy rows) | P3 | BLOCKED | `mockApi.test` pins 300; realism runs at 300 (documented in FINAL_AUDIT_NOTES) |
| LED-40 | e2e coverage | `scripts/run-e2e.mjs` | desktop + 375 | hy/ru | Manager URL guard existed only for `/admin/audit`; Finance page had no E2E smoke | P2 | FIXED | `test:e2e` (finance/settings/backup/users → /403; Finance renders AMD, reload) |
| LED-41 | wishlist durability | `src/store/wishlistStore.ts:66` | 320–1920 | hy/ru | Optimistic wishlist toggle was lost when the user navigated inside the 200–400 ms IndexedDB window: the heart reverted and `/wishlist` rendered empty | P2 | FIXED | `wishlistStore.test` (pending-intent replay + TTL), `test:e2e` wishlist step (8/8 local reproductions green) |
| LED-42 | wishlist race | `src/store/wishlistStore.ts:150` | n/a | n/a | A hydrate response could overwrite an optimistic toggle, and a replayed intent could double-toggle a request still in flight | P2 | FIXED | `wishlistStore.test` ("does not double-toggle when a hydrate overlaps an in-flight toggle"); per-owner queue + version guard |
| LED-43 | a11y contrast | `src/app/admin/FinancePage.tsx:114`, `src/app/admin/finance/*` | 375–1920 | hy/ru | `text-ink-subtle` (#7A8781) was used as caption/meta copy on light admin surfaces — axe **serious** color-contrast, 32 nodes on `/admin/finance` | P2 | FIXED | `test:a11y` (axe 0 serious/critical), `check-guards` (`subtle-body-copy`) |
| LED-44 | performance (CLS) | `src/providers.tsx:284` | 768 | hy | Home painted before CMS copy arrived (announcement strip, hero, footer details), then the whole page jumped — CLS 0.13, occasionally flaky 0.02–0.13 | P2 | FIXED | CLS probe (8/8 runs 0.023), `test:a11y` CLS gate (< 0.1) |
| LED-45 | test defect | `scripts/run-e2e.mjs:457`, `scripts/verify-ux.mjs:381` | n/a | n/a | Finance smoke sampled the dashboard while the KPI cards were still loading, so the "AMD figures" assertion was racy | P3 | FIXED | `test:e2e` (waits for the first `֏`), `test:a11y` screenshots/axe the loaded cards |

## Gate evidence (last full run)

| Gate | Result |
|---|---|
| `npx tsc --noEmit` | exit 0 (0 errors) |
| `node scripts/check-guards.mjs` | PASS — 23 hygiene & token rules clean across `src/` |
| `npx vitest run` | 25 files, 235 tests, 0 failed, 0 skipped |
| `npx vite build` | success (FinancePage chunk 48.49 kB gzip 8.52 kB) |
| `npm run test:e2e` | PASS — storefront, order, RBAC, communication, XSS, persistence, 320/375/768/1280 |
| `npm run test:sync` | PASS — 22/22 rows (hy + ru, two tabs), zero GAP |
| `npm run test:a11y` | PASS — 176 screenshots (375/768/1280/1920 × hy/ru), axe 0 serious/critical, zero console/page errors, zero overflow, home CLS 0.023 |

**Totals: 45 rows — 44 FIXED, 1 BLOCKED (LED-39), 0 OPEN.**
