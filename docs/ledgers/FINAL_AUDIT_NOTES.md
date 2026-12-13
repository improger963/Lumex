# FINAL_AUDIT_NOTES — LUMEX

Companion to [`FINAL_LEDGER.md`](./FINAL_LEDGER.md) (one row per finding) and
[`docs/FINANCE.md`](./docs/FINANCE.md) (money formulas). This file records **how** the audit was run,
what changed, what a reviewer should look at first, and what is still out of reach of a
browser-only build.

Audit baseline: git tag `pre-final-audit`. Every finding below was reproduced from the running app
(dev server **and** `vite preview` on the production bundle, Playwright at 320/375/768/1024/1280/1920/2560,
hy + ru, two tabs) or from a failing automated check, then fixed and re-proved.

---

## 1. Findings by phase

Severity and status per row live in `FINAL_LEDGER.md` (45 rows: **44 FIXED, 1 BLOCKED, 0 OPEN**).

| Phase | Rows | What was actually wrong |
|---|---|---|
| 1 — Defect audit | LED-03 … LED-11, LED-18, LED-19, LED-41, LED-42 | Catalog `pageSize` cap hid most of a real supplier catalog; `ORD-#####` ids could be reused after deleting the newest order; stock + order write were not atomic; double submit created two orders; coupon discount went stale after a cart edit; 150-line carts overflowed; cross-tab edits were stale until reload; guest cart/orders were not merged on login; an expired session left an admin shell rendered; delivery promises drifted between product page, checkout and the stored order; a wishlist toggle was lost when the user navigated inside the IndexedDB write window, and the follow-up hydrate could double-toggle it |
| 2 — Money correctness | LED-01, LED-02, LED-07, LED-23, LED-24 | Three places computed VAT/rounding themselves and could disagree by 1–2 AMD on the same order; seeded orders used a hand-rolled `total*20/120`; per-row finance amounts did not sum to the period KPI because of rounding drift; an old order's margin could be rewritten by later cost/settings edits |
| 3 — Finance layer | LED-21 … LED-30, LED-35 … LED-38 | Finance did not exist; once added it had no Russian dictionary, leaked raw enum labels, had no drill-down, no order-page profit, no product-editor or import-diff warnings, no simulator API, and the VAT field in Settings gave no link to the owner's cost inputs |
| 4 — Security / reliability / performance | LED-12 … LED-17, LED-20, LED-32 … LED-34, LED-36 | Manager could reach control-plane URLs by typing them; finance APIs were only hidden in the UI; `costPrice`/`order.finance` could leak into storefront payloads; saving the settings form could wipe finance inputs; old IndexedDB snapshots crashed the readers; backup/restore missed finance settings and accepted a foreign schema; user/chat text was injected as HTML; random 503s were not gated to an explicit dev opt-in; wide finance tables pushed the page horizontally |
| 5 — UX/UI sweep | LED-31, LED-35, LED-36 | Stray `rounded-t-sm` radii outside the token set; colour-only chart; unnamed tab/table controls; horizontal overflow on 375/768 |
| 6 — SEO / content / sync | LED-37 | The sync matrix did not describe finance settings or the per-order cost snapshot |

### Known weak points re-run explicitly

| Weak point | Result after fix |
|---|---|
| `pageSize` cap | Storefront up to 300, admin export up to 1000 (`mockApi.test`) |
| Order id collision | Monotonic-safe id after deleting the newest order (`mockApi.test`) |
| Stock atomicity | Product + variant + order written in one transaction; cancel/return restores exactly (`mockApi.test`) |
| Coupon recalculation | Discount re-resolved on every cart mutation (`CartCoupon.test.tsx`) |
| Delivery estimate edges | Cutoff, weekends, holidays, on-order, split shipments (`delivery.test` 46 cases, `deliveryOrder.test`) |
| Idempotent place-order | Same idempotency key → one order (`mockApi.test`) |
| Cart sync across tabs | BroadcastChannel + invalidation map (`test:sync`) |
| Guest → account merge | Cart, orders, wishlist merged once, then cleared (`mockApi.test`, `wishlistStore.test`) |
| Session expiry | 7-day TTL, 401 everywhere, UI leaves the admin shell (`permissions.test`, RBAC E2E) |
| Role checks inside the API | `requireAuthorizedSession` in every admin/finance mutation (`financeApi.test`) |
| XSS in user text | Payload rendered as text, no `dangerouslySetInnerHTML` on user content (`test:e2e`, `richText.test`) |
| Backup / restore integrity | Schema check + dry run + finance settings included (`backup.test`) |
| Old IndexedDB snapshot | Migration fills delivery/finance fields (`deliveryMigration.test`) |

---

## 2. Files touched

**New**

- `src/lib/finance.ts` — the whole money engine (pure functions)
- `src/services/mockApiFinance.ts` — admin-only finance API (report, simulator, settings + audit)
- `src/app/admin/FinancePage.tsx`, `src/app/admin/finance/*` — dashboard, margins, tools, reports, settings
- `src/hooks/admin/useAdminFinance.ts`
- `src/lib/__tests__/finance.test.ts`, `src/services/__tests__/financeApi.test.ts`,
  `src/store/__tests__/wishlistStore.test.ts`
- `docs/FINANCE.md`, `FINAL_LEDGER.md`, `FINAL_AUDIT_NOTES.md`

**Changed (behaviour)**

- `src/lib/pricing.ts` — single rounding/VAT path used by cart, checkout, invoice, exports
- `src/services/mockApi.ts` — pageSize caps, collision-safe order ids, atomic stock, idempotency,
  guest merge, settings merge that preserves finance inputs
- `src/services/mockApiCore.ts` — public payload redaction, `RANDOM_ERROR_RATE` gate
- `src/services/mockApiExtensions.ts` — backup/restore coverage + schema check
- `src/services/types.ts` — **additive only**: `FinanceSettings`, `FinanceReport`, `Order.finance`,
  `OrderItem.cost`, finance settings on `StoreSettings`
- `src/services/apiClient.ts` — **additive only**: finance methods re-exported from the mock
- `src/lib/permissions.ts` — admin-only `finance` capability
- `src/router.tsx` — additive `/admin/finance` route behind the role gate
- `src/store/wishlistStore.ts` — durable optimistic toggle, per-owner queue, hydrate dedupe
- `src/app/admin/{OrderDetailPage,ProductFormPage,ProductsListPage,SettingsPage}.tsx` — profit block,
  price warnings, import-diff warnings, finance link
- `src/lib/i18n.ts` — **additive only** (hy + ru)
- `scripts/check-guards.mjs` — two new rules; `scripts/run-e2e.mjs` — manager URL guards + finance smoke
- `docs/SYNC_MATRIX.md` — rows 35–36

---

## 3. Top 25 improvements (highest user/owner impact first)

1. A real **Finance** section: income, profit and break-even computed from actual orders — not invented numbers.
2. Every order now carries a **frozen cost snapshot**, so editing a cost today never rewrites last month's margin.
3. **Per-order P&L** on the order page (revenue net of tax, COGS, shipping we paid vs charged, fees, packaging, ads → contribution).
4. **Money dashboard** with periods, previous-period comparison, run-rate and a break-even point.
5. Every KPI **drills down** to the exact orders behind it, and rows sum exactly to the KPI (largest-remainder allocation).
6. **Profitability matrices** by product, category, brand, price band, delivery method, region, coupon and channel.
7. **Loss lists**: loss-making orders/products, below-target margin, shipping cost > gross profit, dead stock 60/90.
8. **Price simulator** (global / category / price band) showing projected margin and break-even before applying.
9. **Free-shipping threshold recommendation** computed from real order data with the contribution curve.
10. **Bundle/quantity-tier suggestions** for cheap items, with projected AOV and margin effect.
11. **Product editor + CSV import warnings** when a retail price cannot absorb shipping, fees and packaging.
12. **Monthly P&L**, VAT summary (output/input/net), supplier purchase list, inventory at cost and at retail — all CSV/print.
13. **Manager is blocked** from Finance, Settings, Users, Audit and Backup by URL, not just by hidden links (`/403`).
14. **Cost and margin are absent** from storefront responses, JSON-LD, public CSV and emails — enforced by tests and a guard.
15. One **pricing VAT/rounding source**: cart, checkout, confirmation, TrackOrder, invoice, admin order and CSV can no longer drift.
16. **Durable wishlist**: the heart survives a reload/navigation inside the IndexedDB write window; no double-toggle races.
17. **Atomic stock + order** writes, idempotent placement (double click = one order), correct restore on cancel/return.
18. **Collision-safe order ids** even after deleting the newest order.
19. **Settings form no longer wipes** the owner's finance inputs (VAT, shipping cost, fixed costs).
20. **Backup/restore** covers finance settings, validates schema and supports a dry run.
21. **Old IndexedDB snapshots** migrate instead of crashing.
22. **Finance is fully bilingual** (hy + ru) with localized enum labels — no `yerevan_courier` or raw keys.
23. **Horizontal overflow** eliminated on finance tables at 375/768; axe clean on every route.
24. **Two new permanent guards**: `public-cost-leak` and `manual-vat-math`.
25. **Two-tab / RBAC / Finance E2E** added to the release gate, so these regressions fail the build instead of shipping.

---

## 4. Migration notes

- `Order.finance` and `OrderItem.cost` are **additive**. Orders created before the finance layer have no
  snapshot; the dashboard marks them `legacy` and excludes them from COGS/contribution instead of guessing
  a cost. Backfilling is a backend concern (see §6).
- `StoreSettings.finance` is normalized on read (`normalizeFinanceSettings`), so a settings object saved by an
  older build still resolves to a complete, clamped configuration.
- IndexedDB migrations fill delivery and finance fields on old snapshots (`deliveryMigration.test` covers
  a schema-only snapshot).
- `VAT mode` change is mirrored into the legacy `vatRate`/`vatAmount` fields so older readers keep working,
  and the change is written to the audit log.
- No store schema was renamed, no route removed, no i18n value changed — only additions.

---

## 5. Demo limits (what this build is not)

- Everything runs against **IndexedDB in the browser**. One device = one database; two tabs sync through
  BroadcastChannel, but there is no server, no multi-device sync and no server-side authorization.
- Payments are **cash on delivery / mock**, so there is no real acquirer fee, no settlement file and no
  chargeback data.
- Emails are rendered into the **outbox** (preview + CSV), not sent.
- Sign-in is local: passwords are hashed in the browser, login throttling is per-tab.
- Ads, rent, salaries and packaging are **owner-entered estimates**; Finance cannot know them.
- The catalog is a realistic **300-SKU** seed (see BLOCKED), not the supplier's live 480-item price list.
- Lighthouse numbers are measured on the production preview on this machine; they are indicative, not a
  guarantee for a low-end Android device.

---

## 6. Steps to a real backend (in dependency order)

1. Replace `src/services/apiClient.ts` with HTTP calls; keep the exact same function signatures so no UI changes.
2. Move the money engine (`src/lib/finance.ts`, `src/lib/pricing.ts`) to the server and have the client
   *render* totals returned by the API — one authoritative calculation.
3. Server-side authorization: the same capability table as `src/lib/permissions.ts`, enforced per endpoint.
4. Real auth: server sessions/cookies, hashed passwords, rate limiting per IP + account.
5. Persist `Order.finance` at placement time (already the contract) and backfill legacy orders only from
   archived invoices, never from today's cost.
6. Payments: acquirer integration, fee per method, settlement import → replaces the fee estimate.
7. Inventory: real stock transactions table; the atomic write already models it.
8. Email/notification delivery through a provider; the outbox becomes a queue.
9. Scheduled jobs: monthly P&L close, dead-stock snapshot, run-rate refresh.
10. Then: real ad spend + fixed costs import (bank/CSV) instead of typed estimates.

---

## 7. Gates (last full run, real output)

| Gate | Result |
|---|---|
| `npx tsc --noEmit` | exit 0 — 0 errors |
| `npx vitest run` | 25 files, 235 tests, 0 failed, 0 skipped |
| `npx vite build` | success — `FinancePage` chunk 48.49 kB (gzip 8.52 kB) |
| `node scripts/check-guards.mjs` | PASS — 23 rules clean |
| `npm run test:e2e` | PASS — storefront, order, RBAC, communication, XSS, persistence, 320/375/768/1280 |
| `npm run test:sync` | PASS — matrix rows 1–36, zero GAP |
| `npm run test:a11y` | PASS — axe 0 serious/critical on every route, zero console/page errors, zero overflow, home CLS 0.023 |

Chunk sizes are reported in `FINAL_LEDGER.md`; the three pre-existing >500 kB chunks (`apiClient`,
`DashboardRevenueChart`, `vendor-react`) are lazy-loaded per route and unchanged by this work.

### Visual evidence (stored outside the repo)

`npm run test:a11y` captures the full matrix at 375/768/1280/1920 in hy and ru — Home, Catalog, Category,
Product, Cart, Checkout, Account, Admin Dashboard, Orders, Products, Finance, Settings and the rest. Set
`UX_OUT_DIR` to write the PNGs outside the repository:

```powershell
$env:UX_OUT_DIR='D:\Develop\lumex-audit-artifacts\after'; npm run test:a11y
```

"Before" images come from the pre-audit tag, so the comparison is reproducible rather than hand-picked:

```powershell
git worktree add ..\lumex-before pre-final-audit
cd ..\lumex-before\client; npm ci; npm run build
$env:UX_OUT_DIR='D:\Develop\lumex-audit-artifacts\before'; npm run test:a11y
```

---

## 8. BLOCKED

**LED-39 — catalog size.** The brief describes "~480 supplier products with duplicate supplier codes and
missing photos". The seed ships **300** `LX-` SKUs; `mockApi.test` pins that number. Realism testing was done
at 300 (per-piece prices 5–9 AMD, prices 5–170 000 AMD, long hy/ru names, missing images, duplicate codes,
zero-stock items) plus 150-line carts and 1000-row admin exports. Raising the seed to ~480 is a data task, not
a defect: it needs the supplier file, its hy/ru names and photo decisions. Everything the brief asks to
*exercise* at that scale was exercised.
