# LUMEX Backend Architecture — V5 Promotion Engine

Companion to [PRICING_ARCHITECTURE.md](./PRICING_ARCHITECTURE.md). This document
describes the **promotion subsystem as actually implemented** in Backend V5: one
`Promotion` concept covering discounts, campaigns, promo rules, daily offers and
coupon-triggered deals, resolved by a single authoritative engine
(`App\Services\Pricing\PromotionEngine`, §12–§17).

There is **exactly one promotion engine**. The legacy per-product `discount` blob
and category/brand `promo_rules` remain only as isolated demo/legacy client
records; in backend mode every commercial consumer asks `PromotionEngine` and the
server's own `effectiveStatus`. The two are never blended (§36).

---

## 1. The `Promotion` aggregate

A promotion is a versioned row (`Promotion`) with three eager-loaded children:

- **`PromotionTarget`** — what it applies to (`PromotionTargetType`):
  `product`, `variant`, `category`, `brand`, `customer_group`. Each target may be
  an **exclusion** (`is_exclusion`).
- **`PromotionCondition`** — gating facts (`PromotionConditionType`):
  `min_quantity`, `min_eligible_subtotal`, `requires_coupon`, `customer_group`.
- **`PromotionBenefit`** — the reward (`PromotionBenefitType`):
  - line-level — `percent`, `fixed`, `sale_price` (`isLineLevel() === true`),
  - cart-level — `subtotal_reduction`, `free_shipping`.

Plus: `reference` (stable machine key), `priority`, `is_exclusive`,
`is_daily_offer`, `display_priority`, `media_ref`, the `starts_at`/`ends_at`
window, `usage_limit`, `per_customer_limit`, localized `title`/`description`
(`PromotionTranslation`), and optimistic `version`.

---

## 2. Lifecycle (§17)

`PromotionStatus`: `draft`, `scheduled`, `active`, `paused`, `expired`,
`archived`. The **stored** status is operator intent; the **effective** status at
an instant is derived in one place — `PromotionStatus::effective(startsAt, endsAt,
now)` — from the window. `Promotion::effectiveStatus($at)` is the single window
evaluation; `scheduledTeaser` / display read it directly.

Rules enforced:

- Only **Active** prices a discount; **Scheduled** may show a "from" teaser.
  `Draft`, `Paused`, `Expired`, `Archived` **never** lower a price.
- Windows are evaluated **directly against the clock — jobs never gate pricing**
  (§17). A scheduled job may precompute/notify, but a price is live the instant its
  row is Active and inside its window (UTC storage, Asia/Yerevan business clock).
- **Transitions** go through `POST /admin/pricing/promotions/{id}/transition`
  (`PromotionAction`: `schedule`, `activate`, `pause`, `archive`) inside the
  `TransitionPromotion` action — guarded by `expectedVersion`, audited, and
  broadcast. Arbitrary status writes are not accepted from clients.

---

## 3. Targeting & precedence (§13/§14)

`targetsMatch()` evaluates a sellable's `{product,variant,category,brand}` meta
against the promotion's targets:

- **An exclusion match vetoes the promotion immediately** — explicit exclusion
  wins over any inclusion (§14).
- Otherwise the promotion applies if **any** non-exclusion target matches.

**Target precedence** (`PromotionTargetType::precedenceRank()`) mirrors the client
engine: `product`/`variant` = 0, `category` = 1, `brand` = 2, other = 3. The rank
of the *best* matching target is used for tie-breaking and to report the
`PricingSummary.source` (§27). A `customer_group` target is string-scoped through
`target_key` against the context group (§08), so a group-tagged shopper can be the
audience of a promotion.

---

## 4. Stacking & precedence policy (§16)

This is the deliberate, documented core. LUMEX is **non-stacking by default**:

### 4.1 LINE scope (`resolveLine`)
At most **one** line-level promotion applies per sellable — two line promotions
never stack (that was never existing behavior). The winner is the **lowest final
unit price** (the established client rule). Ties break deterministically on
`(priority asc, best-target precedence rank asc, id asc)`. Every loser is recorded
with reason `not_best`; eligibility rejections carry `not_active`, `not_targeted`,
`cart_scope`, `min_quantity`, `customer_group`, `requires_coupon`, `capacity`, or
`no_discount`.

### 4.2 CART scope (`resolveCart`)
Promotions with a cart-level benefit get **exactly one winner**, ordered by
`(priority asc, largest benefit desc, id asc)`. This single-winner rule was
undefined in the client, so a conservative policy is documented rather than
silently combining monetary cart benefits.

### 4.3 Line ↔ cart combination
Allowed **only while both sides are non-exclusive**. An exclusive line promotion
rejects every cart rule and vice versa (reason `exclusive`).

### 4.4 Coupon interaction
A coupon **combines with line promotions** (cart-subtotal semantics, §18/§23) but
**never with a second cart-scope monetary benefit** — when a coupon discount is
present, a `subtotal_reduction` cart promotion is rejected with
`coupon_conflict`; the coupon wins. This is the conservative non-stacking decision.

---

## 5. Benefits (§15)

`computeLineBenefit()` is deterministic and guarded:

- **`percent`** — `base − percentOf(bps)`, lattice-rounded.
- **`fixed`** — `base − amount_minor`, lattice-rounded.
- **`sale_price`** — replace with `sale_price_minor`, lattice-rounded.
- **`cap_minor`** — caps the discount for `percent`/`fixed` (not `sale_price`).

**No artificial discounts (§15):** if the computed discount is `<= 0` or the final
price is `<= 0` or `>= base`, the benefit is refused (`no_discount`) — never
clamped into a fake sale. This mirrors the client `computeDiscountedPrice` guard.
Cart `subtotal_reduction` is clamped to the eligible subtotal (and cap);
`free_shipping` is recorded, not applied to money in V5.

---

## 6. Conditions (§16)

`conditionRejection()` returns a reason or `null` (satisfied):

| Condition | Line scope | Cart (quote) scope |
| --------- | ---------- | ------------------ |
| `min_quantity` | qty ≥ operand (exact `Qty`) | total qualifying qty ≥ operand |
| `customer_group` | context group = operand | context group = operand |
| `requires_coupon` | normalized code = operand | normalized code = operand |
| `min_eligible_subtotal` | *skipped (not decidable per unit)* | eligible subtotal ≥ operand |

Per-customer capacity is re-checked against `PromotionUsage` counts
(`hasCapacity`), so a limit cannot be exceeded across concurrent quotes.

---

## 7. Scheduled teasers (§17/§27)

When no line promotion is currently active, `scheduledTeaser()` finds the earliest
**starting** scheduled promotion that targets the sellable and returns its
expected price + window, so the storefront can show "from <price>, <date>". This is
the server mirror of the client's scheduled `PricingSummary`; it never affects the
payable price.

---

## 8. Daily offers (§20)

Daily offers are ordinary promotions flagged `is_daily_offer`, surfaced by
`DailyOffers::current()` ordered by `display_priority`. They are **selection-only**
— gated on published product, positive available inventory and an effective engine
price — and are edited through `POST /admin/pricing/daily-offers` with the same
transition lifecycle. Windows are returned verbatim (no synthetic deadline, no
auto-rollover).

---

## 9. Administration & integration (§29/§37)

- **API:** `pricing/promotions` and `pricing/daily-offers` CRUD + `/transition`
  (policy-authorised: `discounts` **or** `content.merchandising`). Writes run
  through `UpsertPromotion` / `TransitionPromotion` / `DeletePromotion` actions
  with versioning, price-history and audit.
- **Events (§32/§35):** `promotion.created|updated|transitioned|deleted` and
  `daily_offer.*` broadcast (never confidential per-customer figures) and map to the
  client `pricingChanged` domain event.
- **Admin UI (§37):** the unified «Ակցիաներ և զեղչեր» page
  (`PromotionsPage.tsx`) becomes authoritative in backend mode — server promotions
  are projected onto the existing `PromotionRecord` read model
  (`hooks/admin/useAdminPricing.ts::toPromotionRecord`) so the same table, tabs
  (Active/Scheduled/Draft/Finished) and lifecycle actions render engine rows, while
  demo mode stays byte-for-byte unchanged. The browser never re-derives a price —
  it displays the engine's own `effectiveStatus` and benefit.

---

## 10. Open decisions (documented, not hidden)

- **Cart single-winner** is a chosen conservative policy, not a spec-mandated one;
  if future LUMEX wants stackable cart coupons + promos, the `coupon_conflict`
  guard in `resolveCart` is the single place to revisit.
- **`min_eligible_subtotal` at line scope** is intentionally deferred to the full
  quote; single-unit catalog cards cannot decide a subtotal condition.
- **`free_shipping`** value is carried in `applied` but the shipping line is
  settled by V6 checkout.
- **Promotion usage recording** (`PromotionUsage`) is written on reserve/quote
  persistence; the redemption ledger is finalized in V6.
