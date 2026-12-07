# FINAL_QA_LEDGER — Workstream 07 (complete system validation)

Audit of `d:\Develop\Lumex\client` — storefront, customer account, admin, finance, demo backend.
Base commit: `21f77f5` (`style(design-system): update color tokens with improved contrast and accessibility`).
Nothing was committed, pushed or deployed; no user data was deleted; no test, guard or assertion was
removed, skipped or weakened.

Status vocabulary: **PASS** (executed and green), **FIXED** (reproduced, corrected, re-verified),
**BLOCKED** (cannot be executed in this environment — reason recorded), **OPEN** (reproduced, still
present). Severity: **P0** broken/unsafe, **P1** wrong money or blocked core flow, **P2** visible
inconsistency or missing guard, **P3** polish.

> A row is only marked FIXED when the same check that failed afterwards passed. Metrics are lab
> measurements on this machine against the production preview (`vite preview`); no field/CrUX claim is
> made anywhere in this document.

---

## 1. Release gates — executed on the final source

| # | Gate | Command | Result |
|---|---|---|---|
| 1 | TypeScript | `npx tsc --noEmit` | exit 0, 0 errors |
| 2 | Hygiene & token guards | `node scripts/check-guards.mjs` | 23 rules clean |
| 3 | Production build | `npm run build` | exit 0 |
| 4 | Unit/integration | `npx vitest run` | 25 files, 239 tests, 0 failed, 0 skipped |
| 5 | Browser E2E | `node scripts/run-e2e.mjs` | PASS — storefront, order, admin RBAC, communication, XSS, persistence, 320/375/768/1280 |
| 6 | Sync matrix | `node scripts/run-sync-e2e.mjs` | 22/22 rows PASS (hy + ru, two tabs, reload persistence) |
| 7 | Delivery E2E | `node scripts/run-delivery-e2e.mjs` | PASS — filters/counts, URL replay, product, cart, live admin edits, 375px sheet, frozen promise |
| 8 | Realtime E2E | `node scripts/run-realtime-e2e.mjs` | PASS — relay RBAC, BroadcastChannel a–f, WebSocket relay, cross-context presence |
| 9 | Responsive sweep | `node scripts/test-responsive.mjs` | 305 route/viewport/locale states, 0 overflow, 0 console/page errors, 0 sub-16px inputs, 0 sub-44px targets |
| 10 | 16-width × 27-route matrix | `node scripts/qa-matrix.mjs` | 832 states: overflow 0, wide 0, collisions 0, squeezed 0, console 0, page 0, reqfail 0 |
| 11 | Deferred WS01–06 items | `node scripts/qa-flows.mjs` | 33/33 checks |
| 12 | Backorder policy | `node scripts/qa-backorder.mjs` | 5/5 checks |
| 13 | Accessibility + CLS + screenshots | `node scripts/verify-ux.mjs --mode=after` | axe 0 serious/critical across sampled states, CLS < 0.1 on sampled routes, 176 PNGs |
| 14 | Performance (lab) | `node scripts/qa-perf.mjs` | **FAIL (partial)** — CLS and INP inside budget on all 28 rows; 5 of 28 LCP rows over 2500ms, both on the data-gated catalog/product routes (§5, LX-1010/LX-1011) |

Artifacts: `lumex-qa-ws7/` (matrix, flows, backorder JSON), `docs/ux/after/` (176 PNGs),
`reval-*.log` in the project root. Ports are isolated per harness (4179–4201).

---

## 2. Defects fixed

| ID | Sev | Area | Symptom | Fix | Verification |
|---|---|---|---|---|---|
| LX-1001 | P1 | cart/checkout vs inventory | An `on_order` line the drawer accepted was blocked later by the cart CTA / a checkout blocking banner, so an allowed backorder could not be bought | Eligibility parity across drawer → cart → checkout | `qa-backorder` A–E 5/5 |
| LX-1002 | P2 | orders/inventory | Cancelling an order restored base stock but not the variant quantity | Atomic base+variant restore with a `StockMovement` per line | `mockApi.test` "restores variant stock atomically on cancel" |
| LX-1003 | P2 | orders/inventory | Cancelling a backordered line credited stock that never left the warehouse | Restore only units that were decremented | `mockApi.test` "does not invent stock when a backordered order is cancelled" |
| LX-1004 | P2 | orders/inventory | A `discontinued` product could still be ordered from a stale cart | Refuse the line and leave stock untouched | `mockApi.test` "refuses to order a discontinued product" |
| LX-1005 | P2 | cart/checkout layout | CLS 0.2822 (cart desktop), 0.418 (cart mobile), 0.6131 (checkout mobile): the route fallback was a full-viewport block that collapsed to a short page and pulled the 1370px footer into view | `PublicLayout` `<main>` reserves the fallback height (`min-h-[calc(100dvh-4rem)]`) for non-home routes | CLS 0 in `qa-perf` for cart/checkout, desktop and mobile |
| LX-1006 | P2 | CSV export (orders/products/audit) | `=HYPERLINK(...)` typed into a customer name executed when an admin opened the exported file (CWE-1236); two admin pages kept private copies of the escaper | `neutralizeFormula()` in `src/lib/csv.ts` (`= + - @ \t \r` → leading apostrophe, numbers untouched); both pages now use the shared helper | `csv.test` (7 tests) + `tsc` |
| LX-1007 | P3 | floating contact dock / cookie banner | The dock could settle on top of the cookie banner at 740–1024px: `--lumex-floating-bottom` was derived from a rect that lags one frame when only the banner's `bottom` changes | Derive the banner extent analytically (`actionClearance + 12 + height`) and re-measure on the next frame | `run-e2e` overlap assertion, 3 consecutive PASS runs |
| LX-1008 | P2 | images / LCP | LCP paint trailed the image itself by 0.37–1.0s: every `<LumexImage>` stayed `opacity-0` until a state change landed in a later React commit; catalog LCP images were also `loading=lazy` | Reconcile "already decoded" in `useLayoutEffect`; `priority` images paint on decode; `priorityCount` on catalog/search/wishlist grids | §5 LCP: home desktop cold 3060 → 1792ms, mobile cold 3280 → 2484ms |
| LX-1009 | P3 | admin dashboard CLS | 0.1034–0.1303: the KPI skeleton was 128px while a real `StatsCard` settles at ~152px, so both rows grew and pushed the ~900px chart block down | Skeleton height matched to the settled card (`h-[9.5rem]`) | §5 CLS: admin 0.1303 → 0.0753 cold and warm, inside the 0.1 budget |
| LX-1012 | P3 | a11y harness | axe sampled the cart while its checkout CTA was still busy-verifying and reported the disabled button's text as serious contrast — an inactive component, exempt under WCAG 1.4.3 | Audit waits (bounded 1.2s) for `main` to leave busy/disabled, and `color-contrast` nodes inside `[disabled]`/`[aria-disabled]` are dropped with a printed note | `verify-ux` clean, 176 PNGs |
| LX-1013 | P3 | perf harness | "Cold" was sampled by reloading, which is warm; a single stalled static response could move LCP by 2s while TTFB read 5ms | Cold = fresh context per sample, warm = repeat loads, median of 3, asset pre-warm | §5 (samples printed per row) |
| LX-1014 | P2 | deployment | A static host serves `/catalog` as 404 on direct load; the app ships a history router with no fallback config | `vercel.json` rewrites all paths to `index.html` (config only — nothing deployed) | Local preview serves direct routes; Vercel-side check is BLOCKED (§4) |

---

## 3. Open defects

| ID | Sev | Area | Symptom | Why it is still open |
|---|---|---|---|---|
| LX-1010 | P2 | first-load LCP | The app cannot paint before its own bootstrap: `SeedGate` renders a full-screen loader until `ensureSeeded()` (300 products) **and** the CMS content + settings queries resolve, and the mock API adds 200–400ms per call. Measured warm image paint ≈ FCP + 1.2s, cold ≈ +2s. §5 confirms the cost: every route whose LCP element comes from a query (catalog 2524–2568ms, product 3052–3076ms) misses the budget, while every route that paints a shell first (home, cart, checkout, login, admin) lands at 576–2088ms | Closing it means painting the shell/hero from the i18n seed fallbacks, or seeding in a worker — the exact trade-off that LED-44 resolved in favour of CLS 0.13 → 0.02. Re-opening it is an architecture/product decision, not a defect fix, so it is recorded rather than silently reversed |
| LX-1011 | P3 | catalog time-to-grid | `/catalog` mounts three queries at once — the page query plus two 1000-row pools (`deliveryPoolQuery`, `facetPoolQuery`) used for counts — so the grid appears at 1.6–2.3s and typing in the header search on a cold catalog costs 464–576ms INP | Requires count projections or deferred pooling in the data layer; a UI-side workaround would trade wrong counts for speed |
| LX-1015 | P3 | cover photography | Products share seven studio originals, so imagery can mismatch a specific SKU | Asset gap carried since WS02; no image was invented or reassigned |

---

## 4. Blocked

| ID | Sev | Area | What is blocked | Reason |
|---|---|---|---|---|
| LX-1016 | P2 | deployment | Verifying the SPA fallback on the real host (direct `/catalog`, deep links, 404 page) | The task forbids deployment; `vercel.json` is prepared and the SPA behavior is verified against the local production preview only |
| LX-1017 | P3 | field performance | Any real Core Web Vitals claim | This app ships a local IndexedDB backend; there is no field data. §5 reports lab measurements only |

---

## 5. Performance (§19) — lab measurements, production preview

Method: each row is the **median of three** loads. Cold = a fresh browser context (empty cache,
empty IndexedDB, so it pays the one-off seed); warm = repeat load in the same context. The preview's
file cache is warmed once before sampling, because the first read of a hashed asset on this machine
can stall for seconds and would otherwise decide the gate. Thresholds: LCP ≤ 2500ms, CLS ≤ 0.1
(homepage ≤ 0.05), INP proxy ≤ 200ms (worst event duration from real keystrokes in the header search).

Results — final run `reval-perf6.log` (one line per measurement, all three LCP samples printed; the admin
skeleton fix from LX-1009 was in this build). The previous run `reval-perf5.log` is kept as well: the two
runs differ by up to 1.5s on identical rows (this machine also runs a 21-process desktop browser), which
is why every row is a median and why a row that oscillates around a budget is reported instead of
retried until it passes.

- **CLS: PASS** on every measured state — home 0.0010–0.0106 (budget 0.05), cart and checkout 0,
  product 0–0.0056, login 0, catalog 0.0834–0.0849, admin 0.0753 after LX-1009 (was 0.1034–0.1303).
- **INP proxy: PASS** — worst 136ms (budget 200ms), excluding LX-1011.
- **LCP: 23 of 28 measurements pass.** The five over 2500ms are exactly the two data-gated routes:
  `catalog desktop cold` 2568 (samples 2568/4424/2380), `catalog desktop warm` 2524,
  `catalog mobile warm` 2528, `product desktop cold` 3076 (3076/2740/3504), `product mobile cold` 3052.
  Every route that paints a shell before its data — home 2088/1336 desktop and 1404/984 mobile, cart,
  checkout, login, admin — lands at 576–2088ms. The gap is the bootstrap described in LX-1010: on
  catalog and product the largest element does not exist until the seed gate opens, the route query
  resolves (200–400ms each) and the image decodes, so paint starts at FCP + 1.5–2s.

Before/after for the defect that was fixed (LX-1008), same harness:

| Measurement | Before | After |
|---|---|---|
| home desktop cold LCP | 3060ms | 1792ms |
| home mobile cold LCP | 3280ms | 2484ms |
| home desktop warm LCP | 2712ms | 1600ms |
| LCP element attribution | largest paint sometimes a below-the-fold category tile | always the hero `<img>` |
| hero image `responseEnd` → LCP | +0.37…+1.0s (hidden until a later commit) | +0.02…+0.22s |

Final-run medians for the same rows (run-to-run drift ±1.5s, §5): home desktop cold 2088ms / warm
1336ms, home mobile cold 1404ms / warm 984ms — the hero is always the LCP element.

---

## 6. Section coverage (§02–§22) — what was executed and where the proof lives

| § | Area | Proof |
|---|---|---|
| 02 | Real browser, isolated contexts, disposable data | every harness above: Playwright, fresh context per state, console/pageerror captured (0 in the 832-state matrix and 305-state responsive sweep) |
| 03 | 16 widths × hy/ru × storefront/account/admin | `qa-matrix`: 832 states, 0 overflow; `docs/ux/after`: 176 PNGs |
| 04 | Deferred items A–G (floating controls 740–1024, populated wishlist/compare/cart/checkout/orders/notifications/admin tables, invoice print, footer year, loading/CLS, admin runtime, mobile keyboard) | `qa-flows` 33/33 (A 740–1024 dock, B saved items, C invoice print + content + font, D footer year/tokens, E PDP + chat keyboard, F CMS save state / settings save / backup review) |
| 05 | Homepage & navigation | `qa-flows`, `qa-matrix`, `verify-ux` home states |
| 06 | Search & catalog (hy/ru/translit/keyboard layout/SKU/filters/URL/counts) | `run-e2e` search steps, `qa-flows`, responsive sweep on catalog + query URLs |
| 07 | Product experience | `run-e2e`, `qa-flows` E, responsive sweep on product routes |
| 08 | Cart & checkout (one purchase = one order, idempotency) | `run-e2e` order flow, `mockApi.test` idempotencyKey, `CartCoupon.test` |
| 09 | Inventory/backorder | `qa-backorder` 5/5, `mockApi.test` stock/ledger/cancel cases |
| 10 | Financial correctness | `finance.test`, `financeApi.test` (KPI = rows, snapshot immutability, role boundary), `run-e2e` finance smoke |
| 11 | Auth & customer account | `run-e2e` login/register/recovery/session, `permissions.test`, RBAC in `run-e2e` |
| 12 | Full admin audit | `run-e2e` admin, `qa-flows` F, matrix on 25 admin routes |
| 13 | RBAC (guest/customer/manager/admin × nav, route, API, data, export, realtime) | `permissions.test`, `financeApi.test`, `run-e2e` manager → /403 on finance/settings/backup/users/audit, `run-realtime-e2e` relay RBAC |
| 14 | CMS | `qa-flows` F/cms-save-state, `content.test`, `contentRules.test` |
| 15 | Backup/restore/CSV | `backup.test`, `csv.test`, `qa-flows` F/backup-review |
| 16 | Realtime & sync | `run-sync-e2e` 22/22, `run-realtime-e2e` (BC + WS + presence) |
| 17 | Localization | `i18nKeys.test` parity, matrix in hy and ru, `check-guards` i18n rules |
| 18 | Accessibility | `verify-ux` axe 0 serious/critical, 176 states; keyboard paths in `qa-flows` |
| 19 | Performance | §5 above — CLS and INP inside budget, LCP open on catalog/product |
| 20 | Security & data integrity | §7 below |
| 21 | Routing & deployment readiness | `vercel.json` + direct-route check on preview; host-side BLOCKED |
| 22 | Integration flows A–E | `run-e2e` end-to-end order lifecycle; `qa-flows` A–F |

---

## 7. Security review (§20) — checked, no defect found

- **Rich text / XSS:** `src/lib/richText.ts` is AST-only with a URL protocol allowlist; `javascript:`,
  `data:` and protocol-relative `//host` payloads are rejected. `run-e2e` keeps a `<script>` payload as
  text. No `eval`, `new Function`, `innerHTML` or `dangerouslySetInnerHTML` sink exists in `src/`.
- **Privilege escalation:** the API resolves the caller from the DB session, never from the client
  store — `requireSession` re-reads `db.get('users', session.userId)`, so a tampered
  `localStorage.role` cannot escalate. Blocked users are rejected on every call. Verified by
  `financeApi.test` (401/403) and the manager E2E route checks.
- **Money boundary:** cost/margin fields are stripped before storefront responses (`toPublicProduct`,
  `toPublicOrder`), `stripPassword` on every user payload, `check-guards` (`public-cost-leak`,
  `manual-vat-math`) prevents regressions.
- **Writes:** order creation is idempotent (`idempotencyKey`) and version-checked
  (`assertExpectedVersion`), so double submit cannot duplicate an order or leak stock.
- **CSV injection:** fixed in this pass, LX-1006.
- Accepted limitation (unchanged, by design of a client-only demo): the session token and role live in
  `localStorage`; the server-side check is simulated in the same process.

---

## 8. Preservation audit (§24)

Design system (Sage Emerald v5.0 tokens, 1360px container, `DESIGN_SYSTEM.md` contracts), WS01–06
layout work, React + Zustand stores, IndexedDB schema, API contracts and routes, pricing/inventory
rules, RBAC checks, audit trail, invalidation map and typed realtime events were left intact. All UI
strings remain in `src/lib/i18n.ts` with hy/ru parity; images still go through `LumexImage` +
`studioImages.ts`; API access still goes through `apiClient.ts`. No `any`, `ts-ignore`,
`eslint-disable`, skipped test, weakened assertion or bypassed guard was introduced; guards pass on the
final source.

---

## 9. Files touched by this workstream

Source (24 files, all tracked and uncommitted): `src/app/public/PublicLayout.tsx`,
`src/app/public/ProductPage.tsx`, `src/app/public/SearchPage.tsx`, `src/app/public/WishlistPage.tsx`,
`src/app/admin/DashboardPage.tsx`, `src/app/admin/OrdersListPage.tsx`, `src/app/admin/OutboxPage.tsx`,
`src/components/common/LumexImage.tsx`, `src/components/product/ProductCard.tsx`,
`src/components/product/ProductGrid.tsx`, `src/components/catalog/CatalogBrowser.tsx`,
`src/components/admin/StickySaveBar.tsx`, `src/lib/csv.ts`, `src/lib/__tests__/csv.test.ts`,
`src/services/mockApi.ts`, `src/services/mockApiExtensions.ts`,
`src/services/__tests__/mockApi.test.ts`.

Harness/config: `scripts/run-e2e.mjs`, `scripts/run-sync-e2e.mjs`, `scripts/run-delivery-e2e.mjs`,
`scripts/run-realtime-e2e.mjs`, `scripts/verify-ux.mjs`, new `scripts/qa-matrix.mjs`,
`scripts/qa-flows.mjs`, `scripts/qa-backorder.mjs`, `scripts/qa-perf.mjs`, `vercel.json`,
`docs/DELIVERY.md`.

No schema, contract, price, stock rule, route or copy string was changed.
