# Delivery Time ("Arrives in N days") — Implementation Notes

One calculation rules the whole site: `estimateDelivery()` in `src/lib/delivery.ts`. Catalog chips,
filter counts, the "fastest delivery" sort, the product page, cart, checkout, the order promise,
TrackOrder, the invoice and the JSON-LD offer all call that one pure function, so a promise can never
be earlier than the calculation.

---

## 1. Data model

All additions are optional and backwards compatible (`src/services/types.ts`).

### Product

| Field | Type | Meaning |
| --- | --- | --- |
| `availabilityType` | `in_stock \| on_order \| out_of_stock \| discontinued` | Explicit availability; falls back to `stock > 0 ? in_stock : on_order` |
| `leadTimeDays` | `{ min, max }` | Supplier lead time, used when the item is on order or `qty > stock` |
| `handlingDays` | `number` | Per-product override of the global in-stock handling time |
| `pickupReady` | `boolean` | Can be collected at the store when handling is done |

### Shipping methods (`Settings.shippingMethods[]`)

`ShippingMethodConfig` gained `transitDays { min, max }`, optional per-region overrides
(`regionTransitDays`), an optional per-method `cutoffTime` (falls back to the global cutoff) and
`pickupReadyDays`. Methods stay: `yerevan_courier`, `regions_courier`, `pickup`.

### Global delivery settings (`Settings.delivery`)

```ts
type DeliverySettings = {
  timezone: string;                  // Asia/Yerevan, fixed for the store
  cutoffTime: string;                // '17:00' — later orders start the next working day
  workingDays: number[];             // 0 = Sunday … 6 = Saturday
  holidays: string[];                // 'YYYY-MM-DD'
  handlingDaysInStock: DayRange;
  defaultSupplierLeadTime: DayRange; // used when a product has no leadTimeDays
  pickupReadyDays: DayRange;
  allowOnOrderPurchases: boolean;    // gates every on-order / out-of-stock sale
  splitShipments: boolean;           // note only — see §9
};
```

### Order promise (frozen at placement)

`order.promisedMinDate`, `promisedMaxDate`, `promisedMode`, `promisedMethod`, plus
`promisedAdjustedAt` / `promisedAdjustmentReason` after an admin adjustment. The label is **derived at
render** from the stored keys (`formatPromisedLabel`) so it follows the active language and i18n edits;
the stored dates never change. Settings changes never rewrite a past order.

---

## 2. Calculation rules (`src/lib/delivery.ts`)

1. `resolveAvailability(product)` → explicit `availabilityType`, else `stock > 0 ? in_stock : on_order`.
2. `needsSupplier` when `on_order`, `out_of_stock` or `in_stock && quantity > stock`.
3. `mode`: `discontinued` → `out_of_stock` → `on_order` → `pickup` → `in_stock`.
4. `available` — `false` for discontinued, and for on-order/out-of-stock when
   `allowOnOrderPurchases === false`. Unavailable items never satisfy a concrete speed filter.
5. Store clock is read in `settings.timezone` via `Intl.DateTimeFormat`, never the device timezone.
   Past `cutoffTime`, `startKey = today + 1`; non-working days and holidays are skipped.
6. `ready = startKey + addWorkingDays(lead + handling)`; `date = ready + addWorkingDays(transit)`.
   In stock: `lead = 0`. Pickup: `transit = 0` and handling is `pickupReadyDays`.
7. `minDays` / `maxDays` are calendar days from today in the store timezone.
8. Cart / order: `estimateCartDelivery()` returns the **slowest** line (`maxDays`, then `minDays`),
   and the mixed-mode label becomes `on_order` when any line needs the supplier.

Labels (`delivery.label.*`, hy + ru, plural keys `daysOne/daysFew/daysMany`):

| Condition | Key |
| --- | --- |
| `!available` | `notAvailable` |
| `maxDays = 0` | `today` |
| `min = max = 1` | `tomorrow` |
| `min = 0, max = 1` | `todayOrTomorrow` |
| `min = max ≤ 7` (14 for on-order) | `inDays` (plural) |
| `max ≤ 7` (14 for on-order) | `daysRange` |
| otherwise | `dateRange` (localized `Mon 12 Oct – Wed 14 Oct`) |

Filter buckets are inclusive (`today ≤ 0`, `tomorrow ≤ 1`, `upto3 ≤ 3`, `upto7 ≤ 7`), so a faster
promise also satisfies a slower bucket. `sort: 'delivery_asc'` sorts on the same estimate.

---

## 3. Storefront

| Surface | Behaviour |
| --- | --- |
| `ProductCard` | Delivery chip (`DeliveryChip` → `StatusPill`) + stock indicator; one chip, no extra noise |
| `ProductPage` | `ProductDeliveryBlock`: remembered region, method options with date + price, pickup availability, "only N left", on-order notice, cutoff countdown ("order within 2 h 15 min"); recomputes on quantity/region/method |
| `CartPage` | Per-line estimate (`cart-line-delivery-<id>`) + cart-wide slowest promise, caption with the explicit `min – max` dates (`PromisedDates`), "delivery moved to …" notice when it changes |
| `CheckoutPage` | Same estimate per method, repeated in the summary (`checkout-delivery-estimate` + `PromisedDates`); the promise saved with the order |
| `OrderConfirmationPage`, `TrackOrderPage`, `InvoicePage` | Promise from the order record (not recomputed), always with the stored `min – max` dates (`PromisedDates`) |
| `CatalogPage` / `CategoryPage` / `SearchPage` | Delivery group in `FilterSidebar`: Today / Tomorrow / Up to 3 / Up to 7 / Any, In stock only, Pickup available today, Free shipping eligible, On order (last); counts, `?delivery=`/`?region=`/… URL state, active chips, "clear all", "Fastest delivery" sort |
| Mobile | Same sidebar inside the existing bottom sheet, 44 px targets, horizontal chips |

`useDelivery.ts` owns the shared 30 s store clock (one timer for the whole app, re-synced on
`visibilitychange`), the remembered region (`localStorage.lumex_delivery_region`) and the typed label
hooks.

---

## 4. Admin

- **Product form + table**: availability type, lead min/max, handling override, pickup ready.
- **Bulk edit**: availability / lead time for the selected rows (`adminBulkUpdateProducts`).
- **CSV**: `availabilityType, leadMin, leadMax, handlingDays, pickupReady` import/export with
  validation, preview and row-level errors.
- **Settings → Shipping**: transit per method and per region, cutoff time, working days, holidays
  editor, default handling / supplier lead / pickup days, allow-on-order and split-shipment toggles,
  live "if ordered now: …" preview.
- **Orders**: promised range column + `OrderPromiseCard` (label + explicit stored dates via
  `PromisedDates`), `lateOnly` and `atRiskOnly` filters,
  `adminAdjustOrderPromise(id, { minDate, maxDate, reason }, { expectedVersion })` → `statusHistory`
  (`kind: 'delivery'`), audit row, `order_delivery_updated` outbox notification, realtime event.
- **Dashboard**: "orders at risk of delay" counter (`atRiskOnly`: promise ends within 2 days or has
  already passed) linking to `/admin/orders?atRisk=1`.
- **RBAC**: managers may edit product lead times and adjust promises; only `admin` may change
  shipping/holiday settings (checked inside the api, not only in the UI).

---

## 5. Sync and SEO

- `product.changed` with `stock`/`availabilityType`/`leadTimeDays`/`handlingDays`/`pickupReady` and
  `settings.changed` with `delivery` invalidate the `deliveryChanged` domain → catalog chips, filter
  counts, product page, cart and an open checkout refresh without reload.
- Realtime goes through `publishRealtime` → `BroadcastChannelTransport` (or WS when configured) →
  `RealtimeBridge`, so an admin edit lands in another tab within a second.
- Cutoff/quota labels refresh at the boundary via the shared clock (30 s) plus `visibilitychange`,
  always in `Asia/Yerevan`.
- Product JSON-LD: `availability` (`InStock` / `PreOrder` / `OutOfStock` / `Discontinued`) and
  `shippingDetails.deliveryTime` (handling + transit ranges) from the same settings.

---

## 6. Files touched

**Core / data**
`src/lib/delivery.ts` (new), `src/lib/validation.ts`, `src/lib/constants.ts`, `src/lib/i18n.ts`,
`src/lib/seo.ts`, `src/services/types.ts`, `src/services/db.ts` (v7), `src/services/seed.ts` (v11),
`src/services/mockApi.ts`, `src/services/mockApiExtensions.ts`, `src/services/apiClient.ts`,
`src/services/realtime/RealtimeClient.ts`, `src/services/realtime/transports.ts`.

**Hooks**
`src/hooks/useDelivery.ts` (new), `src/hooks/useProductFilters.ts`, `src/hooks/admin/useAdminOrders.ts`,
`src/hooks/admin/useAdminProducts.ts`.

**Components**
`src/components/delivery/DeliveryChip.tsx` (new), `src/components/delivery/ProductDeliveryBlock.tsx` (new),
`src/components/delivery/PromisedDates.tsx` (new), `src/components/admin/OrderPromiseCard.tsx`,
`src/components/order/OrderTimeline.tsx`,
`src/components/catalog/FilterSidebar.tsx`, `src/components/catalog/CatalogBrowser.tsx`,
`src/components/catalog/CatalogToolbar.tsx`, `src/components/catalog/ActiveFilterChips.tsx`,
`src/components/product/ProductCard.tsx`.

**Pages**
`src/app/public/ProductPage.tsx`, `CartPage.tsx`, `CheckoutPage.tsx`, `OrderConfirmationPage.tsx`,
`TrackOrderPage.tsx`, `InvoicePage.tsx`, `CatalogPage.tsx`, `CategoryPage.tsx`, `SearchPage.tsx`,
`account/OrderDetailPage.tsx`;
`src/app/admin/ProductsListPage.tsx`, `ProductFormPage.tsx`, `SettingsPage.tsx`, `OrdersListPage.tsx`,
`OrderDetailPage.tsx`, `DashboardPage.tsx`.

**Tests / docs**
`src/lib/__tests__/delivery.test.ts` (new), `src/services/__tests__/deliveryMigration.test.ts` (new),
`src/services/__tests__/deliveryOrder.test.ts` (new), `scripts/run-delivery-e2e.mjs` (new),
`package.json` (`test:e2e:delivery`), `docs/DELIVERY.md` (new), `docs/API_CONTRACT.md`.

No route was added; no design token was added; no existing api signature changed.

---

## 7. Migration notes

`DB_VERSION = 7`, `SEED_VERSION = 11`. The version bump only triggers the idempotent backfill in
`seed.ts`; nothing is deleted or re-created.

Backfill per product:

| Before | After |
| --- | --- |
| `stock > 0`, no `availabilityType` | `availabilityType: 'in_stock'`, `leadTimeDays` stays undefined |
| `stock = 0`, no `availabilityType` | `availabilityType: 'on_order'`, `leadTimeDays: { min: 5, max: 7 }` |
| `LX-…` supplier rows (imported) | `on_order` with the default supplier lead time until an admin edits them |
| legacy `PG-…` SKUs | renumbered to `LX-…` (`internalCode` preserved) |
| already configured product | untouched (`availabilityType`, `leadTimeDays`, `handlingDays`, `pickupReady`) |

Settings are merged, not replaced: an existing `Settings` record keeps `shippingMethods`,
`freeShippingThreshold`, payment methods, etc., and receives the `delivery` block defaults when it is
missing. Orders, carts, users, wishlists and coupons are not rewritten by the delivery migration —
`deliveryMigration.test.ts` seeds legacy rows (including an order and a user) and asserts both the
migration result and that existing data survives.

---

## 8. Tests

```bash
npm run lint                 # tsc --noEmit
npm run test                 # vitest
npm run build
npm run check:guards
npm run test:e2e             # storefront/order/RBAC/communication/XSS/persistence/320-375-768-1280
npm run test:e2e:delivery    # delivery-specific (needs `npm run build` first)
```

Unit coverage (`delivery.test.ts`, 46 cases): in stock, on order, `qty > stock`, cutoff before/after,
weekend roll, holiday, pickup, regions, `allowOnOrderPurchases` off, mixed cart (slowest wins), label
thresholds and plural forms in hy/ru, bucket matching, `isPromiseAtRisk` / `isPromiseOverdue`,
timezone edge cases (injectable `now`).

Integration (`deliveryMigration.test.ts`, `deliveryOrder.test.ts`): backfill rules, SKU renumbering,
promise frozen at placement, admin adjustment → audit + timeline + outbox.

`run-delivery-e2e.mjs` phases: 1) catalog counts vs visible results for every option, chips on 100 %
of cards, URL round-trip in a new tab, back/forward, Russian parity; 2) product page block, region
memory across reload, method switch; 3) cart line estimate; 4) admin Settings transit change → live
update in an already-open product page; 5) admin bulk lead-time change → live product page + catalog
chip equality; 6) 375 px sheet, 44 px targets, no horizontal overflow; 7) placed-order promise: the
checkout summary window must be stored verbatim (`promisedMinDate` / `promisedMaxDate` read back from
IndexedDB), then the identical `min – max` text must appear on confirmation → TrackOrder → invoice →
admin detail, and must stay byte-identical after an admin transit edit (3–3 → 7–8).

---

## 9. Known limitations (nothing blocking)

- **Split shipments** is persisted and shown as a note ("order may arrive in parts"), but there is no
  partial-shipment scheduling UI: the cart always shows the single slowest date, which is the spec's
  default behaviour when the setting is off.
- **E2E is headless Chromium only** (the project's browser resolver fallback); Firefox/WebKit are not
  exercised, and the scripts are not wired into CI.
- **Clock-boundary e2e** is not simulated with an injected clock: the run relies on the real store
  clock (on the run date it was past Friday's 17:00 cutoff, which is why `Today`/`Tomorrow` were
  legitimately empty and the fastest bucket was "1–3 days"). Cutoff/next-day maths itself is covered
  by the injectable-`now` unit tests.
- 320/375/768/1280 are covered by the e2e; the 1440–2560 sweep comes from the earlier responsive
  phase (`docs/responsive/`) and was not re-run in this session.
- **Mixed-cart slowest-date** is guaranteed by `estimateCartDelivery` and covered by unit/integration
  tests; the e2e places a single-line cart (checkout requires address + payment selection).

---

## 10. Final report

**17 PASS, 9 FIXED, 0 BLOCKED**

PASS
1. `npx tsc --noEmit` → 0 errors.
2. `npx vitest run` → 11 files, 87 tests pass.
3. `npx vite build` → OK.
4. `node scripts/run-e2e.mjs` → PASS (storefront, order, admin RBAC, communication, XSS, persistence, 320/375/768/1280).
5. `node scripts/run-delivery-e2e.mjs` → PASS.
6. `node scripts/check-guards.mjs` → 8/8 hygiene rules.
7. Filter badge equals the number of visible cards for Today/Tomorrow/Up to 3/Up to 7/Any, in hy and ru.
8. Every product card carries a non-empty delivery chip, no raw i18n keys leak.
9. Product page delivery block: region remembered after reload, method switch changes date and price, pickup availability shown.
10. Cart line + cart-wide estimate come from the same function (`estimateCartDelivery` = slowest line).
11. Admin Settings transit change propagates to an already-open product page without reload.
12. Admin bulk lead-time change propagates to the open product page and the catalog chip text matches.
13. Single shared store clock (30 s + `visibilitychange`) in `Asia/Yerevan`; cutoff reflected in chips.
14. Migration backfill (stock>0 → in_stock, stock=0 → on_order + default lead, LX- rows, explicit fields preserved).
15. Order promise frozen at placement; admin adjustment writes audit + timeline + outbox notification.
16. Product JSON-LD offers carry `availability` and `shippingDetails.deliveryTime`.
17. Placed order stores `promisedMinDate`/`promisedMaxDate` (YYYY-MM-DD) and every surface (cart,
    checkout summary, confirmation, TrackOrder, invoice, account order, admin detail) shows the same
    explicit window; an admin settings change afterwards leaves the stored and displayed dates intact.

FIXED (found during this session's verification)
1. Delivery e2e read the wrong node for speed counts (a decorative span, then a hidden duplicate row's empty `innerText`) → reads the row's `textContent` and takes the last number, which is visibility-independent.
2. Waits never resolved in background tabs (`polling: 'raf'`) → `polling: 400` on every wait.
3. Phase 4 pinned the watched tab's region before the delivery block existed (a persisted `kotayk` hid the Yerevan change) → wait for the block, then pin and assert `yerevan`.
4. Phase 5 relied on `/catalog?onOrder=1` (empty on a fresh seed) → deterministic admin bulk edit with summary-change waits.
5. Admin bulk helper targeted a hidden duplicate search input and the hidden base-ui checkbox input → `:visible` selectors, `[data-slot="checkbox"]` click, `aria-checked` wait.
6. Mobile bottom-sheet filter test ids duplicated the desktop sidebar → `.last()`.
7. `deliveryOrder.test.ts` broke `tsc` (optional `defaultSupplierLeadTime`/`splitShipments`, possibly-undefined `shippingMethods`) → typed helper + guarded map.
8. Dashboard "orders at risk" counted only overdue orders → now uses `atRiskOnly` (due within 2 days, overdue included) and links to `/admin/orders?atRisk=1`.
9. Docs/types claimed a frozen `promisedLabel`, but the API never wrote it and nothing read it → field removed; and the promise surfaces only showed the derived label → new `PromisedDates` renders the stored `min – max` window on cart, checkout summary, confirmation, TrackOrder, invoice, account order and the admin card (single formatter, no recomputation).

BLOCKED: none.
