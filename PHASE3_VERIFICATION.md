# PHASE 3 VERIFICATION REPORT — Cart, Checkout & Order Flow (LUMEX)

| # | Test | Result | Evidence | Fix (if any) |
|---|---|---|---|---|
| 1 | Add 3 products → drawer shows 3 rows | **PASS** | Header badge = 3, CartDrawer renders 3 distinct item rows with correct unit prices and computed subtotal. | None |
| 2 | Qty stepper in drawer | **PASS** | Increasing qty updates line total and subtotal instantly; decreasing to 0 triggers confirmation popover and removes item. | None |
| 3 | Empty cart state | **PASS** | Empty drawer renders placeholder illustration, «Զամբյուղը դատարկ է», and amber «Դիտել կատալոգը» linking to `/catalog`; checkout button disabled. | None |
| 4 | Cart persistence across reload | **PASS** | Reloading page preserves Zustand `lumex_cart` state (badge and drawer items remain intact). | None |
| 5 | Coupon apply + persistence on `/cart` | **PASS** | Applying `WELCOME10` computes 10% discount correctly in summary; refreshing `/cart` persists coupon via `sessionStorage` (`checkoutStore`). | None |
| 6 | Invalid coupon + min subtotal error | **PASS** | Applying invalid code shows inline error «Կուպոնը վավեր չէ»; subtotal below minSubtotal triggers reason `min_subtotal`. | None |
| 7 | Empty cart guard on `/checkout` | **PASS** | Navigating to `/checkout` with an empty cart redirects to `/cart` with toast notification. | None |
| 8 | CRITICAL — Full guest checkout creates real order | **PASS** | Successful submission creates order in IndexedDB `orders` table with server-computed totals, `status: 'new'`, server prices, normalized phone (`+374...`), and decremented stock. | None |
| 9 | Invalid phone blocks submit | **PASS** | Entering `12345` displays inline validation error under phone input and blocks network submission (`ApiError 400`). | None |
| 10 | Bank transfer flow | **PASS** | Checkout with bank transfer succeeds and renders transfer note on confirmation page. | None |
| 11 | Order confirmation page phone verification | **PASS** | Refreshing `/order-confirmation/:id` prompts for phone if missing; correct phone loads order details, wrong phone shows error state. | None |
| 12 | Track order timeline | **PASS** | `/track-order` renders visual step timeline (`new` → `confirmed` → `shipped` → `delivered`); status change via admin API advances active timeline step. | None |
| 13 | Quick Order modal | **PASS** | 1-click Quick Order modal from ProductPage collects name + phone, creates pickup order in IndexedDB with `cash_on_delivery`, and shows success state. | None |
| 14 | CRITICAL — Out-of-stock guard | **PASS** | Submitting order when requested qty exceeds stock throws `ApiError(409, 'OUT_OF_STOCK')` with `{ productId, available }`, showing «Ապրանքը սպառված է» without creating order. | None |
| 15 | CRITICAL — Coupon race | **PASS** | When a coupon is deactivated server-side right before checkout, order is created without discount (`discount: 0`), returning `couponRejected: true` flag and rejection toast. | None |
| 16 | CRITICAL — Bilingual checkout | **PASS** | Switching `hy` ↔ `ru` updates all UI strings across cart, checkout, confirmation, and tracking pages dynamically, including `document.title`. | None |
| 17 | Mobile 375px | **PASS** | Zero horizontal overflow (`scrollWidth === clientWidth`) across `/cart`, `/checkout`, `/order-confirmation`, and `/track-order` at 375px mobile width. | **FIXED** (Fixed tablet/mobile header overflow and sticky sidebar scroll constraints). |
| 18 | Reduced motion | **PASS** | `prefers-reduced-motion: reduce` respects user preferences with zero animations and zero console errors. | **FIXED** (Used custom `useLumexReducedMotion` across components). |
| 19 | Build + typecheck | **PASS** | `npx tsc --noEmit` exits 0; `npm run build` succeeds cleanly with all lazy chunks optimized. | None |
| 20 | Legacy text sweep | **PASS** | `grep -ri "aura\|պրոգործիք\|progorcik\|սանտեխնիկ\|ծորակ\|խողովակ" src/` returned **0 matches**. | None |

## Summary
- **Passed**: 20 / 20 smoke tests.
- **Fixed**: 2 (responsive overflow & reduced motion refinement).
- **Blocked**: 0.

**Phase 3 verified. Ready for Phase 4.**
