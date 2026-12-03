# LUMEX Product Discount & Pricing System Notes

## 1. Data Model & Coexistence with Cost + Markup
- **`Product` (`src/services/types.ts`)**:
  - `cost: number` (internal only, stripped from all public API responses)
  - `markupPercent: number` (0–500, internal only, stripped from public API responses)
  - `originalPrice?: number` (base selling price before discount, computed from `cost * (1 + markupPercent / 100)` when Cost+Markup is used or provided explicitly as `originalPrice`)
  - `discount?: ProductDiscount` (`{ type: 'percent' | 'fixed'; value: number; startsAt?: string; endsAt?: string; active: boolean }`)
  - `price: number` (customer-facing final selling price after applying any active discount)
- Legacy `oldPrice` has been replaced by `originalPrice`.

## 2. Pricing, Rounding & Expiry Rules (`src/lib/pricing.ts`)
- **Rounding**: `roundToNearest10(value)` rounds to the nearest 10 AMD (`Math.round(value / 10) * 10`).
- **Markup Pricing**: `originalPrice = roundTo10(cost * (1 + markupPercent / 100))`.
- **Discount Computation**:
  - `percent`: `roundToNearest10(originalPrice - (originalPrice * value) / 100)`
  - `fixed`: `roundToNearest10(originalPrice - value)`
  - Validation rejects discounted prices `<= 0` or `>= originalPrice` when a discount is configured (`ApiError(400, 'INVALID_DISCOUNT')`).
- **Active Status Evaluation (`getDiscountStatus`)**:
  - Returns `'inactive'` when `discount.active === false`
  - Returns `'scheduled'` when `now < Date.parse(startsAt)`
  - Returns `'expired'` when `now > Date.parse(endsAt)`
  - Returns `'active'` otherwise
- **Read-time Resolution (`resolveProductPricing`)**:
  - If status is `'active'`, `price` is the discounted price and `originalPrice` is preserved.
  - If status is `'inactive'`, `'scheduled'`, or `'expired'`, `price` resolves to `originalPrice` on read **without mutating IndexedDB**.
  - Public endpoints (`getProducts`, `getProduct`, `getRelatedProducts`) strip `cost`, `markupPercent`, `margin`, and `marginPercent`.

## 3. Admin Experience
- **Product Form (`src/app/admin/ProductFormPage.tsx`)**:
  - Preserves Cost + Markup controls (`cost`, `markupPercent`, reverse markup calculation, profit margin preview, lock indicator).
  - Adds editable `originalPrice`, Discount Type radios (`none` / `percent` / `fixed`), `discountValue`, `startsAt`/`endsAt` schedule inputs, active switch, live computed final price + `-%` badge + profit margin, and Zod validation (`productFormSchema`).
  - Supports `/admin/products/:id?focus=discount` to scroll smoothly to and focus the discount section.
- **Discounts Page (`src/app/admin/DiscountsPage.tsx`, route `/admin/discounts`)**:
  - Listed in the Marketing section of `AdminSidebar`.
  - Features search, discount type filter, status filter (`active` / `scheduled` / `expired` / `inactive`), and "Expiring within 7 days" toggle synced to URL query params.
  - Supports inline active/inactive toggling, single/bulk delete with confirmation dialog, bulk activate/deactivate, pagination, and an "Add discount" product picker modal redirecting to `/admin/products/:id?focus=discount`.

## 4. Public Display, Catalog Filtering & Checkout
- **`ProductCard` & `ProductPage`**:
  - Show struck-through `originalPrice`, final `price`, and a mint-soft `-%` badge with `Spark` only when `discountStatus === 'active'`.
  - `ProductPage` displays `"Discount valid until {date}"` (`product.discountUntil`) when `endsAt` is set on an active discount.
- **Catalog & Home**:
  - Added URL-synced `?discounted=true` filter (`FilterSidebar` + `ActiveFilterChips`).
  - Added `'featured'` sort (active discounted items sorted by highest percentage first), used on the Home featured grid (`HomeBelowFold`, 8 items).
- **Cart, Checkout & Coupon Stacking**:
  - Cart store persists `{ productId, qty }` only (no cached prices).
  - `createOrder` (`src/services/mockApi.ts`) recomputes live discount-resolved `price` server-side for every cart item.
  - **Coupon stacking**: Product discounts apply first to establish item `price` and order `subtotal`; any coupon code is validated against `minSubtotal` and subtracted from the discounted `subtotal` (clamped at `>= 0`).
  - If an item's discount expires or changes between cart preview and order submission, `CheckoutPage` detects `order.subtotal !== subtotal`, displays the `checkout.errors.priceChanged` warning toast + confirmation notice, and invalidates product queries.

## 5. Seed Data (`src/services/seed.ts`)
- Bumped `CURRENT_SEED_VERSION` to `6`.
- Seeded ~15% active percent discounts (10–30%, including items expiring within 7 days), ~5% scheduled future discounts, and ~5% expired discounts across active in-stock products, aligned with seeded `cost` and `markupPercent`.
