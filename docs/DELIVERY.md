# Delivery Time — Calculation Rules

Single source of truth: [`src/lib/delivery.ts`](../src/lib/delivery.ts). Every surface that says
"arrives in N days" calls into this module — catalog chips, the delivery filter and its counts, the
`Fastest delivery` sort, the product page block, cart, checkout, the order promise, tracking,
invoices and the product JSON-LD. Nothing else may do date arithmetic.

The module is pure: no DB access, no React, no hidden `Date.now()` default that callers cannot
override (`now` is always an injectable argument).

---

## 1. Data model

### Product (`Product` in `src/services/types.ts`)

| Field | Type | Meaning |
| --- | --- | --- |
| `availabilityType` | `in_stock \| on_order \| out_of_stock \| discontinued` | Optional. Missing values are inferred from `stock`. |
| `leadTimeDays` | `{ min, max }` | Supplier lead time in **working days**, used when the item must be ordered. Falls back to the global default. |
| `handlingDays` | `number` | Optional override of the global in-stock handling time. |
| `pickupReady` | `boolean` | `false` disables pickup for the product. |

`availabilityType` resolution: `product.availabilityType ?? (product.stock > 0 ? 'in_stock' : 'on_order')`.

### Shipping methods (`ShippingMethodConfig` in `Settings.shippingMethods`)

| Field | Meaning |
| --- | --- |
| `transitDays` | Working days in transit after the parcel leaves the warehouse. |
| `regionTransitDays` | Per-region override keyed by `StoreSettingsRegion.id`. |
| `pickupReadyDays` | Pickup-only override of the ready window. |
| `cutoffTime` | Per-method cutoff (`HH:mm`), overrides the global one. |
| `cost`, `freeAbove`, `enabled` | Unchanged pricing/flags. |

Built-in fallbacks when settings omit them (`METHOD_TRANSIT_DEFAULTS`):
`yerevan_courier {0,1}`, `regions_courier {1,3}`, `pickup {0,0}`.

### Global settings (`Settings.delivery`)

```ts
{
  timezone: 'Asia/Yerevan',
  cutoffTime: '17:00',
  workingDays: [1, 2, 3, 4, 5, 6],   // 0 = Sunday
  holidays: ['2026-12-31'],           // YYYY-MM-DD in the store timezone
  handlingDaysInStock: { min: 0, max: 0 },
  defaultSupplierLeadTime: { min: 5, max: 7 },
  pickupReadyDays: { min: 0, max: 0 },
  allowOnOrderPurchases: true,
  splitShipments: false,
}
```

`resolveDeliverySettings()` never throws: strings are trimmed with fallbacks, `workingDays` is
deduped/sorted and must be non-empty, holidays are filtered to `YYYY-MM-DD`, ranges are clamped to
`>= 0` and swapped when `min > max`.

### Order promise (`Order`)

`promisedMinDate`, `promisedMaxDate`, `promisedMode`, `promisedMethod` are written **once** at
placement, plus `promisedAdjustedAt` / `promisedAdjustmentReason` when an admin moves the date. The
human label is never stored: it is derived from those date keys on render (`formatPromisedLabel`), so
it always follows the active language and later i18n edits. Later stock, lead-time or shipping-rule
changes never rewrite a past order.

---

## 2. The algorithm (`estimateDelivery`)

1. **Resolve the method first, against the full store settings.** Callers may pass a
   `ShippingMethodConfig` or a method id; ids are looked up in `settings.shippingMethods` **before**
   the settings object is narrowed to `DeliverySettings` (otherwise configured transit days and
   region overrides would be lost for id-based callers such as the catalog filter).
2. **Availability** → `in_stock`, `on_order`, `out_of_stock`, `discontinued`.
3. **Needs supplier?** `on_order`, `out_of_stock`, or `in_stock` with `quantity > stock`.
4. **Mode precedence**: `discontinued` → `out_of_stock` → `on_order` → `pickup` → `in_stock`.
5. **Purchasable?** `discontinued` is never available; `on_order` / `out_of_stock` follow
   `allowOnOrderPurchases`; everything else is available.
6. **Handling**: pickup → `method.pickupReadyDays ?? settings.pickupReadyDays`; otherwise
   `product.handlingDays ?? settings.handlingDaysInStock`.
7. **Lead**: `needsSupplier ? (product.leadTimeDays ?? settings.defaultSupplierLeadTime) : {0,0}`.
8. **Transit**: pickup → `{0,0}`; otherwise `regionTransitDays[region] ?? method.transitDays ??
   METHOD_TRANSIT_DEFAULTS[method]`.
9. **Cutoff**: read the wall clock in the store timezone; when `now >= cutoff` the clock starts at
   **tomorrow** (`method.cutoffTime ?? settings.cutoffTime`).
10. **Dates**: `ready = addWorkingDays(start, lead + handling)`, then
    `date = addWorkingDays(ready, transit)`. `addWorkingDays(key, 0)` rolls forward to the first
    working day, so a Sunday/holiday start never leaks into a promise.
11. **Days**: `minDays` / `maxDays` are calendar-day offsets from today in the store timezone.

Nothing is truncated optimistically: the displayed maximum is the actual worst case.

---

## 3. Worked examples

Store timezone `Asia/Yerevan` (UTC+4, no DST), default settings, Monday **2026-10-05**, Yerevan
courier `{0,1}`.

| Input | Result |
| --- | --- |
| In stock, 10:00 | `05-10 .. 06-10`, 0–1 days → "Today or tomorrow" |
| In stock, 18:00 (past 17:00) | `06-10 .. 07-10`, 1–2 days |
| In stock, Sunday 10:00 | `12-10 .. 13-10` (Sunday skipped), 1–2 days |
| In stock, holiday on 06-10 | `05-10 .. 07-10`, max 2 days |
| On order `{5,7}`, 10:00 | `10-10 .. 14-10`, 5–9 days (Saturday is a working day, Sunday is not) |
| In stock, qty 2 with stock 1, lead `{3,3}` | `08-10 .. 09-10`, 3–4 days, mode `on_order` |
| Regions `{1,3}` | `06-10 .. 08-10`, 1–3 days |
| Pickup, ready today | `05-10`, 0 days, mode `pickup` |
| Regions override `armavir {2,5}` | 2–5 days |
| 20:30 UTC on 05-10 | Store clock is already 06-10 00:30 — cutoff not passed for the new day |

---

## 4. Labels

`buildLabelKey()` picks the copy; `formatDeliveryLabel()` renders it through `i18n` (hy + ru).

| Condition | Key |
| --- | --- |
| Not available | `delivery.label.notAvailable` |
| `maxDays <= 0` | `delivery.label.today` |
| `minDays = maxDays = 1` | `delivery.label.tomorrow` |
| `minDays = 0, maxDays = 1` | `delivery.label.todayOrTomorrow` |
| `minDays = maxDays <= threshold` | `delivery.label.inDays` (plural) |
| `maxDays <= threshold` | `delivery.label.daysRange` |
| otherwise | `delivery.label.dateRange` with formatted dates |

- `threshold` is **7** days, or **14** for on-order/out-of-stock windows.
- On-order and out-of-stock windows are wrapped by `delivery.label.onOrderPrefix`; pickup by
  `delivery.label.pickupPrefix`. `formatDeliveryRangeLabel()` returns the bare window for
  "Order anyway (5–7 days)".
- Plural selection for `inDays`: Russian uses `daysOne` (1, 21, 31…), `daysFew` (2–4, 22–24…),
  `daysMany` otherwise; Armenian uses `daysOne` for 1 and `daysMany` for everything else.
- Dates are formatted with `Intl` (`hy-AM` / `ru-RU`) at **UTC noon** of the date key, so a visitor
  in another timezone never sees a shifted day.
- Stored/neutral ranges (audit, outbox, notes) use `DD.MM.YYYY – DD.MM.YYYY`
  (`formatPromiseRangeNeutral`).

---

## 5. Cart and order promise

`estimateCartDelivery(lines, …)` computes every line with the same function and returns the
**slowest** one (largest `maxDays`, then largest `minDays`). A mixed cart reports mode `on_order`, so
the copy never implies everything ships today. Split shipments never shorten the promise, so only one
window is shown.

At placement `createOrder()` stores the promise on the order (`promisedMinDate` / `promisedMaxDate` plus
`promisedMode` / `promisedMethod`). `formatPromisedLabel()` renders it relative to today while the
window is still ahead, and falls back to real dates once it is in the past; the stored keys are the
only source, so a later settings change cannot move a placed order.

Every surface pairs that label with the stored window through `PromisedDates`
(`data-testid="promised-dates"`): the cart-wide estimate, the checkout summary, the confirmation page,
TrackOrder, the invoice, the account order detail and `OrderPromiseCard` in the admin order detail.
The cart and checkout show the **live** estimate (`estimateCartDelivery`); once the order exists every
surface reads the frozen keys instead of recomputing them.

`adminAdjustOrderPromise(id, { minDate, maxDate, reason })` (admin **or** manager) validates the
keys, requires a reason, appends a `kind: 'delivery'` timeline entry, writes an audit row, enqueues
`order_delivery_updated`, and publishes `promisedDate` realtime events.

`isPromiseOverdue` / `isPromiseAtRisk` drive the admin `late` / `at risk` filters and the dashboard
`ordersAtRisk` counter (open orders only — delivered, cancelled and returned are excluded).

### Pre-order positioning and stock restoration

`allowOnOrderPurchases` (default `true`) is the single switch for selling beyond stock on hand:

- `estimateDelivery` reports `available` for `on_order` / `out_of_stock` lines while the switch is on,
  so the product page and the delivery label advertise the backorder honestly.
- `validateCartLines` (the cart/checkout gate) raises `out_of_stock` only when a line cannot be sold:
  `discontinued`, or zero/short stock with the switch **off**. A short line with the switch on is a
  backorder, not a blocking issue; `price_changed` is likewise only relevant for sellable lines.
- `createOrder` enforces the same rule for plain and variant lines — a variant line is blocked only
  when `variant.stock < qty` **and** the switch is off. Stock and the `stockMovements` ledger record
  only the units actually taken (`fromStock = min(stock, qty)`), so a fully backordered line writes no
  movement and never drives the stored stock below zero.
- Cancelling or returning an order restores only the quantity the ledger proves was deducted for that
  order (`reason: 'order'`, matched per product+variant and clamped to the ordered quantity). A
  backordered unit that never left stock is never invented back into it.

---

## 6. Filters and sorting

`deliveryBucket()` is inclusive by the **end** of the window: `today` (≤ 0), `tomorrow` (≤ 1),
`upto3` (≤ 3), `upto7` (≤ 7), `later`. Unavailable estimates always land in `later`.
`matchesDeliverySpeed()` therefore lets a faster product satisfy a slower bucket
("Up to 3 days" includes today and tomorrow). `Fastest delivery` sorts by `maxDate`, then `minDate`.

The catalog, category and search pages no longer filter by delivery: the sidebar exposes category, brand,
price, availability and spec facets only. `estimateDelivery()` still drives the promise chip on every
card, the product-page block, cart/checkout and the `Fastest delivery` sort, and `api.getProducts`
keeps accepting `deliverySpeed` / `deliveryRegion` / `pickupToday` / `freeShipping` / `onOrder` for
API compatibility — the storefront simply stops sending them, so a bookmarked link that still carries
them renders the unfiltered grid.

---

## 7. Live refresh

- One shared clock (`useDeliveryNow`, 30 s tick) feeds every delivery component, re-rendering once at
  the cutoff boundary instead of once per card. It also re-syncs on `visibilitychange`.
- `getCutoffCountdown()` / `getNextCutoffRefreshDelayMs()` expose the "order within 2 h 15 min"
  hint: minutes are counted only on working days, and the refresh is capped at 30 minutes
  (15 minutes when the cutoff has already passed).
- Realtime: `product.changed` carrying `availabilityType` / `leadTimeDays` / `handlingDays` /
  `pickupReady` / `stock`, and `settings.changed` carrying `delivery`, both invalidate the
  `deliveryChanged` domain — chips, counts, product page, cart and an open checkout update without a
  reload. Cross-tab updates ride the same events.

---

## 8. SEO

`buildProductSchema()` accepts `availability` (`InStock` / `PreOrder` / `OutOfStock` /
`Discontinued`) and `shippingDetails` (`handlingMinDays` / `handlingMaxDays` / `transitMinDays` /
`transitMaxDays`, destination `AM` by default), emitting a schema.org `OfferShippingDetails` block
built from the same settings.

---

## 9. Migration

`SEED_VERSION = 11` upgrades an existing DB in place (users, sessions, orders, carts, coupons are
preserved):

- `availabilityType` missing → `in_stock` when `stock > 0`, otherwise `on_order`.
- `leadTimeDays` missing on an out-of-stock product → `{5, 7}` (the default supplier lead time).
  In-stock products keep no lead time.
- `pickupReady` missing → `true`.
- Explicitly configured products are left untouched.
- Imported supplier rows (`LX-…`) stay `on_order` until an admin edits them.
- `Settings.delivery` missing → merged over `getDefaultDeliverySettings()`.

---

## 10. Tests

- `src/lib/__tests__/delivery.test.ts` — in stock, on order, quantity > stock, cutoff before/after,
  weekends, holidays, non-working days, pickup, regions and region overrides, store-timezone edge
  cases, cart slowest-line behaviour, bucket/filter logic, hy/ru labels and plural rules, date and
  cutoff helpers, settings sanitisation.
- `src/services/__tests__/deliveryMigration.test.ts` — migration defaults, untouched explicit
  values, preserved settings/orders/users, seed-version bump.
