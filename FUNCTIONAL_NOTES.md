# LUMEX — Functional Fixes & Hardening Notes

All functional, data-integrity, branding, cleanup, and automated testing fixes completed with zero changes to visual design tokens, `DESIGN_SYSTEM.md`, layout, `types.ts` public contracts, `apiClient.ts` exports, store shapes, or React Query keys.

## Summary of Fixes by Step

### 1. P0 — `pageSize` Cap & Full Exports
- Verified `paginate()` in `src/services/mockApi.ts` caps `pageSize` at `1000` (defaults unchanged: `24` for public catalog, `20` for admin tables) across products, orders, discounts, and users, while `getCategories`, `getBrands`, `adminGetCoupons`, and `getProductsByIds` return full datasets without truncation.
- Audited all public & admin UI call sites (`CategoriesPage`, `BrandsPage`, `OrderDetailPage`, `OrdersListPage`, `CartDrawer`, `CartPage`, `CheckoutPage`, account `OrderDetailPage`): all request `<= 1000` (or fetch exact cart/order IDs via `getProductsByIds`).
- Updated `handleExportCsv` in `src/app/admin/OrdersListPage.tsx` to iterate across all pages (`totalPages`) with `pageSize: 1000` so CSV exports always include every filtered order even above 1,000 rows.

### 2. P0 — i18n Completeness & Dev Missing-Key Guard (`src/lib/i18n.ts`)
- Confirmed `toast.orderPlaced`, `toast.open`, and `checkout.paymentMethodLabel` exist and are strings in both `hy` and `ru`; verified `OrderConfirmationPage.tsx` and `TrackOrderPage.tsx` use `t('checkout.paymentMethodLabel')` cleanly (never object key `checkout.payment`).
- Audited all 749 static `t('...')` keys and all dynamic `t(...)` key templates across `src/` against `hy` and `ru`: `855` keys in `hy`, `855` keys in `ru`, `0` missing or non-string keys.
- Added `cart.coupon.autoRemovedMinSubtotal` in both `hy` and `ru` for explanatory auto-removal toasts.
- Configured dev-only `missingKeyHandler` (`saveMissing: true` gated behind `import.meta.env?.DEV`) logging `console.warn` on any missing key during development without affecting production builds.

### 3. P1 — Random Network Error Gating (`src/services/mockApi.ts`)
- Updated `RANDOM_ERROR_RATE` to `import.meta.env.DEV && import.meta.env.VITE_MOCK_ERRORS === 'true' ? 0.05 : 0`.
- Production builds and default dev/test sessions never inject random `503 TRANSIENT_ERROR` failures unless explicitly opted in via `VITE_MOCK_ERRORS=true` in dev.

### 4. P1 — Synchronous Coupon Recalculation & `minSubtotal` Enforcement
- Added pure `computeCouponDiscount` in `src/lib/pricing.ts` and unified `mockApi.validateCoupon` and `mockApi.createOrder` on it.
- Extended `validateCoupon` response and `AppliedCoupon` in `src/store/checkoutStore.ts` with optional `minSubtotal` and `expiresAt` (backward compatible with existing session storage).
- Added shared hook `src/hooks/useCartCouponSync.ts` used by `CartDrawer.tsx`, `CartPage.tsx`, and `CheckoutPage.tsx`:
  - Recomputes coupon discount synchronously on every cart subtotal change (qty change, item removal).
  - Auto-removes coupon immediately if subtotal drops below `minSubtotal` (or if expired/invalid), updating totals cleanly and emitting a single explanatory warning toast (`cart.coupon.autoRemovedMinSubtotal`) without duplicate-toast firing when multiple consumers are mounted.

### 5. P1 — Collision-Safe Monotonic Order IDs (`src/services/mockApi.ts`, `src/services/seed.ts`)
- Added persistent `nextOrderNumber` counter in IndexedDB `meta` store, initialized to `10001 + orders.length` during seed.
- Inside `createOrder` write transaction (`['orders', 'products', 'coupons', 'meta']`), next order ID is assigned as `ORD-${Math.max(metaNextOrderNum, maxExistingOrderNum + 1)}` and persisted atomically to `meta.nextOrderNumber`. Deleting any order (including the latest one) never causes ID reuse or collision.

### 6. P2 — Branding & Safe Seed Migration (`seedVersion` 7 → 8)
- Updated `metadata.json` app name and description from `ProGorcik` to `LUMEX — Լույս քո աշխատանքին`.
- Updated `src/services/seed.ts` SKU prefix from `PG-${1000 + num}` to `LX-${1000 + num}`.
- Bumped `CURRENT_SEED_VERSION` to `8` and implemented a **non-destructive in-place upgrade path** (`storedVersion > 0 && storedVersion < 8`):
  - Migrates existing `PG-*` product SKUs to `LX-*` in IndexedDB.
  - Backfills `nextInternalCode` and `nextOrderNumber` in `meta` if missing.
  - **Preserves all `users`, active `sessions`, `addresses`, `orders`, `coupons`, `settings`, and cart product IDs** so logged-in sessions and active carts remain unbroken.

### 7. P2 — Dead Code & Repository Cleanup
- Deleted unused `src/components/common/PlaceholderView.tsx`.
- Consolidated `src/components/catalog/Pagination.tsx` into `src/components/common/Pagination.tsx` (`buildPaginationHref`), updated `CatalogBrowser.tsx` and `SearchPage.tsx`, and deleted the duplicate file.
- Removed exact duplicate route `order-confirmation/:id` from `src/router.tsx` (covered by `order-confirmation/:orderId`).
- Moved legacy `PHASE*_NOTES.md` and `PHASE*_VERIFICATION.md` files into `docs/archive/`, keeping `DESIGN_SYSTEM.md` and active technical notes in root.

### 8. P2 — Automated Test Coverage (Vitest + RTL + `fake-indexeddb`)
- Added devDependencies `vitest`, `@testing-library/react`, `fake-indexeddb`, `jsdom`, `"test": "vitest run"` script, `vitest.config.ts`, and `src/test/setup.ts`.
- Added 3 test suites (9 tests total):
  - `src/lib/__tests__/pricing.test.ts`: selling price, margin, product discount windows, coupon percentage/fixed/cap/`minSubtotal`/expiry rules.
  - `src/services/__tests__/mockApi.test.ts`: `LX-` seeding, `pageSize` 300 & 1000, 150 cart IDs via `getProductsByIds`, monotonic collision-safe order IDs across create → delete → create, `minSubtotal` validation, in-place v7 → v8 migration preserving sessions/users, 52+ orders pagination, and 25 concurrent API calls with zero 503s.
  - `src/app/public/__tests__/CartCoupon.test.tsx`: full `CartPage` integration rendering showing `SAVE5000` coupon auto-removal and toast notification when qty reduction drops subtotal below 35,000 ֏.

## Verification & Smoke Test Matrix
- `npm run lint` (`tsc --noEmit`): 0 errors.
- `npm run build` (`prebuild` sitemap + `vite build`): 0 errors.
- `npm test` (`vitest run`): 3 files, 9/9 tests passing.
- `vite preview` server startup & HTTP serve verified locally.
- Live headless Chromium browser click-through (e.g., interactive drag/reload in real Chromium): **BLOCKED** — Playwright/browser binary automation is out of scope for this environment; cart persistence, `SAVE5000` minSubtotal flow, order ID collision safety, `pageSize` 300/1000, and i18n parity are verified via Vitest + `fake-indexeddb` + RTL + `i18next` static audits instead.
