# LUMEX Backend Architecture — V5 Pricing & Commercial Engine

This document describes the **commercial pricing domain as actually implemented**
in Backend V5. It complements (does not replace) the V1 foundation conventions in
[ARCHITECTURE.md](./ARCHITECTURE.md), reuses the V2 identity/RBAC/audit/
localization plumbing and the V3 catalog entities, and reads V4 availability as a
pure input. Where a rule here differs from a generic default, the rule here wins
for the pricing domain.

Reference spec: `LUMEX BACKEND V5 — PRICING, PROMOTIONS & COMMERCIAL ENGINE`
(§03–§11 / §21–§34). Promotion semantics are documented separately in
[PROMOTION_ARCHITECTURE.md](./PROMOTION_ARCHITECTURE.md).

---

## 1. Scope & ownership

V5 establishes **one authoritative pricing core**. Every commercial number the
platform emits — catalog price cards, PDP prices, cart validation, admin
previews, and (from V6) checkout quotes — is produced by
`App\Services\Pricing\PricingEngine`. Nothing else is allowed to compute a price.

Ownership rules that are enforced in code:

- **`PricingEngine` is the single read authority.** `priceCatalog()`,
  `priceSellable()` and `quote()` are the only entry points that yield a price.
  Controllers, Resources, Jobs and the Reverb broadcaster never do arithmetic on
  money; they call the engine and serialize its output.
- **The client never computes an authoritative price (§36/§38).** Submitted
  prices, discount percentages and tier figures from the browser are always
  re-derived server-side. The storefront overlay (`usePricing.ts`) substitutes
  the server card verbatim and is dormant in demo mode.
- **Inventory is an input, never an owner.** `DailyOffers` gates an offer on
  positive available stock by reading V4 balances; pricing never writes them.
- **Money is integer minor units only.** 1 AMD = 100 luma, held in `int`
  columns; floating point never touches an authoritative value.

What V5 deliberately does **not** own:

- **Order placement / checkout (§39).** Coupon *reservation* is implemented as a
  transactional, idempotent hold ready for V6, but placing an order and
  *consuming* a coupon land in V6. V5 stops at the quote snapshot.
- **CMS merchandising.** Daily-offer selection returns the authoritative shape;
  the homepage/banner presentation plugs into it later.

Laravel 12, PHP 8.5, MySQL 8.4, Redis 7.4, Sanctum, Reverb. No new frameworks, no
competing pricing engine, no silent mock fallback, no fabricated prices.

---

## 2. Layering

Pricing follows the project-wide thin-controller flow, with one addition — every
price is funnelled through a single engine:

```
Route (can.permission / policy) → Form Request → Controller → PricingEngine → Models
   PricingEngine = PriceListResolver + PromotionEngine + CouponValidator + TaxResolver
                                          │
                                          └→ event → audit listener + Reverb broadcast
                                                     + post-commit cache invalidation
```

- **`App\Services\Pricing\PricingEngine`** composes four collaborators:
  - `PriceListResolver` — base price + list selection + volume tiers (§07–§11),
  - `PromotionEngine` — the single promotion core (§12–§17, see the promotion doc),
  - `CouponValidator` — pure coupon benefit math (§18),
  - `TaxResolver` — configured-only tax (§21).
- **`PricingContext`** carries the resolved buyer facts for one call: the
  evaluation instant (`CarbonImmutable` in UTC), the customer pricing group, the
  live per-customer list assignment, an optional normalized coupon code, and the
  actor id. A guest context has `group = null` and `assignedList = null`.
- **Actions** (`App\Actions\Pricing\*`) are the *only* writers of commercial
  configuration (promotions, coupons, customer assignments, base prices, bulk).
  They run inside `PricingTransaction` (a DB transaction with deterministic row
  locking), bump optimistic `version`, record price history, emit an
  after-commit audited event, and bust caches. `RecordsPricingMutation` is the
  shared write concern.
- **Resources** are the only serialization path. Money renders as AMD **major**
  numbers (each resource converts the stored integer minor units via its own
  `major()` helper), ids render as **strings**, timestamps as
  ISO-8601 — matching the V1 client contract the storefront already consumes.

---

## 3. Money, precision & rounding (§05)

`App\Domain\Money` is the single arithmetic primitive:

- Immutable, stored as `int $minorUnits` + a `Currency` enum (AMD, 2 decimals).
- Built from an exact **decimal string** (`fromString`) or integer minor units
  (`fromMinorUnits`); construction from a float is impossible by design.
- Percentages are **basis points** (`percentOf(int $bps)`), so rates survive as
  integers; `split()`/`divide()` reconcile totals exactly (100.00 ÷ 3 →
  33.34 + 33.33 + 33.33, never a lost or invented unit).

**The LUMEX price lattice.** Displayed unit prices snap to the nearest 10 AMD
(1000 luma) — `Money::PRICE_LATTICE_MINOR`. `onLattice('nearest'|'up'|'down')` is
the only rounding of a unit price, and only the engine calls it. An undiscounted
stored base price keeps its value untouched; a promo/tier output is lattice-rounded
once. Quantity scaling multiplies the integer minor unit price by a `decimal(14,3)`
qty and rounds **half-up exactly once** (`PricingEngine::scale`).

---

## 4. Base price resolution & price lists (§06–§08)

`PriceListResolver::basePrices()` returns the starting price per sellable, keyed
`type:id`, choosing in this order:

1. **Explicit price-list item.** Eligible lists sorted by `(priority asc, id
   asc)`; the first list that has an item for the sellable wins.
2. **Stored base** — the product's `base_price_minor` plus the signed variant
   delta (`price_delta_minor`).

A sellable with neither an explicit list price nor a positive stored base resolves
to **`null` — "no price"**. A `null` card is **not purchasable** and is never
coerced to zero (§06); `quote()` throws `NOT_PURCHASABLE` rather than emit a fake
total.

**Price-list types** (`PriceListType`): `Retail`, `Wholesale`, `Vip`, and a
per-customer assignment target. **Customer eligibility (§08):** restricted lists
(wholesale/VIP/customer) are only ever considered when the buyer holds a live
`CustomerPricingAssignment` (or a group tag); **guests see Retail only** —
enforced in `eligibleLists()` by restricting `type` to `Retail` when both
`group` and `assignedList` are null. This is the isolation the V5 contract test
(`PricingContractTest`) proves: a wholesale-tagged shopper gets 1200 while a guest
gets the retail 1500 for the same SKU.

---

## 5. Volume tiers (§11)

`PriceListResolver::volumeTier()` + `PricingEngine::applyTier()` keep the
established **whole-line ladder** semantics: the highest qualifying `min_qty`
step applies to the entire line (a percent off, or a flat unit price). Comparisons
are exact decimal (`App\Support\Qty`). Graduated per-unit splitting is never
invented. A tier that produces no real reduction (`>= current`) is recorded as
rejected and the pre-tier price is kept.

---

## 6. Computation sequence (the authoritative pipeline)

For one sellable, `PricingEngine::priceOne()` composes strictly in this order:

```
price list / stored base  →  winning LINE promotion (PromotionEngine::resolveLine)
                          →  volume tier on top (lattice-rounded)
                          →  §05 lattice rounding
```

For a whole quote, `PricingEngine::quote()` then layers cart scope (§22/§23):

```
line totals (subtotal, effective subtotal)
  → one winning CART promotion + one coupon (sequential clamp)
  → §23 allocation of the cart discount across eligible line totals
  → §21 configured tax on the net commercial total
  → QuoteResult (subtotal, discount, total, tax, applied[], rejected[], expiresAt)
```

Discount allocation (§23) is **deterministic**: proportional integer floor per
line, then the remainder distributed one minor unit at a time to the largest lines
first (ties by line order). Totals reconcile exactly and no line goes negative.
`PricingSummary.source` uses the client vocabulary (§27): `none`, `price_list`,
`product`, `category`, `brand` (by best-target precedence rank); `status` is
`none` / `active` / `scheduled`.

---

## 7. Quotes, snapshots & history (§22/§24–§26)

- **Quote (`PriceQuote`)** — the multi-line commercial result, addressable by an
  opaque `public_id`, stamped with the current `PricingRevision` and an
  `expires_at` = `now + lumex.pricing.quote_ttl_minutes` (default 30). Re-reading
  a stored quote requires the owning shopper (`auth:sanctum`).
- **Snapshot (§24)** — a quote persists its resolved line prices, applied
  promotions/coupon and tax so the number cannot silently change under a shopper.
- **Price history (§25)** — every base-price write (`sellables/{type}/{id}/base-price`)
  and commercial mutation appends a `PriceHistory` row with a
  `PriceHistorySource` (`manual`, `bulk`, `import`, `price_list`, …). The
  `price-history` read surface is capability-gated (`pricingHistory`).
- **Admin preview (§26)** — `POST /admin/pricing/preview` runs the same engine for
  an arbitrary buyer/cart without persisting anything, returning the full
  applied/rejected explanation. Multi-capability (`priceLists | discounts |
  customerPricing`).

---

## 8. Coupons — validation vs. redemption boundary (§18/§19)

`CouponValidator` is **pure**: it reproduces the V1 client reason vocabulary
(`invalid`, `not_started`, `expired`, `min_subtotal`, `usage_limit`,
`per_user_limit`, plus `group`) and computes the benefit. Missing and inactive
codes return an identical `invalid` (anti-enumeration, §18). It never writes.

**Reservation (§19)** is the authenticated checkout-boundary hold implemented now,
consumption reserved for V6:

- `POST /coupons/reserve` creates a `CouponReservation` (uuid) inside
  `PricingTransaction`, guarded by an **idempotency key** — a replay answers 200
  with the original, a fresh hold answers 201. Holds expire after
  `lumex.pricing.coupon_hold_ttl` (default 900s).
- Staff can list live holds and release a stuck one
  (`POST /admin/pricing/coupon-reservations/{reservation}/release`). Release and
  (future) consume are the only state transitions; consumption is **not wired to
  order placement in V5**.

---

## 9. Tax (§21)

`TaxResolver` reads rates **only** from effective `tax_configurations` rows —
nothing is hardcoded. Modes (`TaxMode`):

- **`vat_inclusive`** — extracted from the quoted total:
  `tax = round(total × rate / (100 + rate))`, net = total − tax; adds nothing.
- **`vat_exclusive`** — `tax = round(net × rate)` added on top (`adds_to_total`).
- **`turnover`** — informational business obligation; **never** added to the
  customer total.
- **`none`** / no effective config — reports `configured: false` so callers can
  surface the gap instead of inventing a rate.

Selection prefers the default, then the most recent `effective_from`, honoring an
optional region.

---

## 10. Daily offers (§20)

`DailyOffers::current()` is **selection only — never a competing engine**. It
orders flagged promotions by `display_priority` and gates each candidate on three
authoritative facts (published product, positive available inventory, an effective
`PricingEngine` price) before marking it purchasable. Windows are returned
verbatim for the client countdown — **no synthetic deadline, no automatic
rollover**; an expired offer stops qualifying until an administrator configures
the next one. Public surface: `GET /pricing/daily-offer`.

---

## 11. Bulk & import/export (§30/§31)

- **Bulk price management** runs on a **preview → confirm** state machine
  (`PriceBulkOperation`, `bulkPrices`). Modes (`PriceBulkOperationMode`):
  `set_price`, `percent_adjust`, `fixed_adjust`, `round_up`, `round_down`.
  `POST /admin/pricing/bulk/preview` computes the affected set (dry-run, no
  writes) and returns an operation id; `POST .../{bulkOperation}/confirm` applies
  it inside a transaction, writing price history per row. Confirm is idempotent
  (a replay reports `replayed`).
- **Price import/export** reuse the existing architecture (no parallel job
  runner). `POST /admin/pricing/imports` (multipart, `priceListImport`) enqueues a
  `PriceImporter` batch on the Redis-backed queue and polls per-row progress;
  unknown SKUs are rejected in dry-run. `GET /admin/pricing/exports`
  (`priceLists`) streams a raw file body (not a JSON envelope).

---

## 12. Cache isolation & invalidation (§27/§34)

`App\Support\PricingCache` namespaces every authoritative read under Redis db 1
with the `lumex-cache-` prefix; price cards are keyed by
`type:id:qty:list:group` so a wholesale figure can never be served to a guest.
`InvalidatePricingCache` (after-commit listener) busts the affected families on
`promotion.*`, `daily_offer.*`, `price_list.*`, `bulk_price.*`,
`tax_configuration.*`, `price_import.*` and base-price writes. TTLs come from
`lumex.pricing.cache` (`quote_ttl`, `promotion_ttl`, default 120s).

---

## 13. Realtime events (§32/§35)

`PricingEvent` emits dotted broadcast types (`promotion.created`,
`daily_offer.updated`, `bulk_price.completed`, `tax_configuration.*`,
`price_import.queued`, `price_export.completed`, `coupon.reserved|consumed|
released|expired`, …). Broadcasts are confined to authorized channels; **private
customer prices and confidential commercial configurations are never broadcast**.
The client `RealtimeClient` maps every V5 type to the `pricingChanged` domain
event, which busts the pricing query families in `queryKeys.ts`.

---

## 14. Endpoints

Public (anonymous or shopper-scoped, §28):

| Method | Path | Notes |
| ------ | ---- | ----- |
| GET  | `/pricing/price?type&id&qty` | single authoritative card (`throttle:quote`) |
| GET  | `/pricing/daily-offer` | today's featured offer or `null` |
| POST | `/pricing/quote` | multi-line quote → `{quote}` (`throttle:quote`) |
| GET  | `/pricing/quotes/{publicId}` | owner re-read of a stored snapshot (`auth`) |
| POST | `/coupons/validate` | pure validation (`throttle:coupon`) |
| POST | `/coupons/reserve` | authenticated checkout-boundary hold (`auth`, idempotent) |

Admin (`auth:sanctum` + `active`, §29; capability in parentheses):

| Group | Paths | Capability |
| ----- | ----- | ---------- |
| Preview | `POST pricing/preview` | Form-Request multi-cap |
| Price lists | `pricing/price-lists` CRUD, `/retire`, `/items` (PUT) | `priceLists` |
| Volume tiers | `pricing/volume-tiers` CRUD | `priceLists` |
| Promotions | `pricing/promotions` CRUD, `/{id}/transition` | policy: `discounts`\|`content.merchandising` |
| Daily offers | `pricing/daily-offers` CRUD, `/{id}/transition` | policy (as promotions) |
| Coupons | `pricing/coupons` CRUD, `coupon-reservations`, `/{res}/release` | `coupons` |
| Customer pricing | `pricing/customer-pricing`, `customers/{id}/pricing`, `customer-assignments/{id}/revoke` | `customerPricing` |
| Tax | `pricing/tax-configurations` CRUD | `taxConfig` |
| History | `pricing/price-history` | `pricingHistory` |
| Base price | `pricing/sellables/{type}/{id}/base-price` | `products` |
| Bulk | `pricing/bulk` + `/preview`, `/{id}/confirm` | `bulkPrices` |
| Import | `pricing/imports` POST/GET | `priceListImport` |
| Export | `pricing/exports` GET | `priceLists` |

Admin envelopes mirror the existing convention: list →
`{items,page,pageSize,total,totalPages}`; single → `{priceList|promotion|coupon|
tax|assignment|reservation|operation|tier: …}`; store → `201` + `created:true`;
base-price → `{changed,previousMinor,newMinor}`; preview → `{pricing}`; quote →
`{quote}`; price card → `{price}`; daily offer → `{offer|null}`.

---

## 15. Frontend integration (§36–§38)

- **`client/src/services/http/pricing.ts`** — raw camelCase HTTP adapters that
  mirror the resource contract exactly. **`pricingTransport.ts`** — the selector
  exposing `isBackend()`; backend-mode failures surface unchanged (**no fallback
  to mock prices**), demo-mode backend-only methods reject with `ApiError 501`, and
  public price reads return `null` in demo mode so the storefront keeps its
  isolated demo logic.
- **`apiClient.ts`** exposes the surface as `api.pricingApi` on the existing
  facade. **`hooks/usePricing.ts`** overlays the authoritative card onto the demo
  price in `ProductCard`, `DailyOfferCard` and the PDP (`ProductPage.tsx`),
  variant-aware — demo-mode rendering is byte-for-byte unchanged.

---

## 16. Open decisions & boundaries

Documented honestly so incomplete functionality is never presented as finished:

- **Order placement / coupon consumption** are V6. V5 reserves but does not
  redeem against an order.
- **Cart-side `min_eligible_subtotal`** conditions are evaluated only in the
  full-quote path (`resolveCart`), not at single-unit scope.
- **`free_shipping`** benefit is recorded in the quote's `applied` list but the
  shipping line itself is settled by V6 checkout; V5 does not fabricate a
  shipping credit.
- **Multi-currency** is not enabled: all price lists, coupons and tiers are
  AMD-only in V5; the engine echoes `AMD` on every quote.
- **Automatic daily-offer rollover** is intentionally absent (§20) to avoid
  synthetic deadlines.
