# LUMEX — Global Interactive Experience & Motion System Progress

## 1. Execution Checkpoint & Environment Notes

- **Scope Lock**: Preserving LUMEX visual identity (`DESIGN_SYSTEM.md` v6.0), palette, typography, pricing/business logic, i18n (`hy`/`ru`) key parity, and selector contracts for E2E/sync suites.
- **Git Safety Tag**: Workspace `/app/applet` has no `.git` repository; recorded as baseline constraint/blocker for automated git tagging. Baseline visual snapshots (`docs/ux/before/`, 176 PNGs) serve as the pre-implementation visual baseline.
- **Workstream Execution Plan**: WS01 -> WS02 -> WS03 -> WS04 -> WS05 -> WS06 -> WS07 & WS08 -> WS09, running `npx tsc --noEmit`, `npm run guards`, `npx vitest run`, and `npx vite build` after each workstream.

---

## 2. Complete Route Inventory (`src/router.tsx`)

### Public Storefront Routes (`PublicLayout`)
1. `/` (`HomePage`)
2. `/catalog` (`CatalogPage`)
3. `/category/:slug` (`CategoryPage`)
4. `/brands` (`BrandPage`)
5. `/brands/:slug` (`BrandsSlugRedirect` -> `/brand/:slug`)
6. `/brand/:slug` (`BrandPage`)
7. `/product/:slug` (`ProductPage`)
8. `/search` (`SearchPage`)
9. `/wishlist` (`WishlistPage`)
10. `/compare` (`ComparePage`)
11. `/faq` (`FaqPage`)
12. `/cart` (`CartPage`)
13. `/checkout` (`CheckoutPage`)
14. `/payment-simulator/:orderId` (`PaymentSimulatorPage`)
15. `/invoice/:orderId` (`InvoicePage`)
16. `/order-confirmation` (`OrderConfirmationPage`)
17. `/order-confirmation/:orderId` (`OrderConfirmationPage`)
18. `/track-order` (`TrackOrderPage`)
19. `/login` (`LoginPage`)
20. `/register` (`RegisterPage`)
21. `/forgot-password` (`ForgotPasswordPage`)
22. `/contact` (`ContactPage`)
23. `/legal/delivery` (`DeliveryPage`)
24. `/legal/returns` (`ReturnsPage`)
25. `/legal/privacy` (`PrivacyPage`)
26. `/legal/terms` (`TermsPage`)
27. `/legal/:slug` (`CmsPage`)
28. `/page/:slug` (`CmsPage`)
29. `/dev/styleguide` (`StyleguidePage`)
30. `/403` (`ForbiddenPage`)
31. `*` (`NotFoundPage`)

### Customer Account Routes (`RequireAuth` + `AccountLayout`)
32. `/account` (`ProfilePage`)
33. `/account/orders` (`AccountOrdersPage`)
34. `/account/orders/:id` (`AccountOrderDetailPage`)
35. `/account/addresses` (`AddressesPage`)
36. `/account/notifications` (`NotificationsPage`)
37. `/account/password` (`PasswordPage`)

### Admin ERP/CRM/CMS/Finance Routes (`AdminLayout`)
38. `/admin/login` (`AdminLoginPage`)
39. `/admin` (`DashboardPage`)
40. `/admin/products` (`ProductsListPage`)
41. `/admin/products/new` (`ProductFormPage`)
42. `/admin/products/:id` (`ProductFormPage`)
43. `/admin/products/:id/edit` (`ProductFormPage`)
44. `/admin/categories` (`CategoriesPage`)
45. `/admin/brands` (`BrandsPage`)
46. `/admin/orders` (`OrdersListPage`)
47. `/admin/orders/new` (`ManualOrderPage`)
48. `/admin/orders/:id` (`OrderDetailPage`)
49. `/admin/returns` (`ReturnsPage`)
50. `/admin/returns/:id` (`ReturnDetailPage`)
51. `/admin/customers` (`CustomersPage`)
52. `/admin/customers/new` (`CustomerDetailPage`)
53. `/admin/customers/:id` (`CustomerDetailPage`)
54. `/admin/promotions` (`PromotionsPage`)
55. `/admin/discounts` (redirect -> `/admin/promotions?tab=active`)
56. `/admin/coupons` (`CouponsPage`)
57. `/admin/suppliers` (`SuppliersPage`)
58. `/admin/purchases` (`PurchasesPage`)
59. `/admin/purchases/:id` (`PurchaseDetailPage`)
60. `/admin/inventory` (`InventoryPage`)
61. `/admin/promo-rules` (redirect -> `/admin/promotions?kind=category`)
62. `/admin/moderation` (`ModerationPage`)
63. `/admin/chats` (`ChatsPage`)
64. `/admin/outbox` (`OutboxPage`)
65. `/admin/content` (`ContentHubPage`)
66. `/admin/content/pages` (`ContentPagesPage`)
67. `/admin/content/pages/:slug` (`ContentPagesPage`)
68. `/admin/content/media` (`MediaLibraryPage`)
69. `/admin/content/:kind` (`ContentEditorPage`)
70. `/admin/finance` (`FinancePage`)
71. `/admin/users` (`UsersPage` — admin role)
72. `/admin/settings` (`SettingsPage` — admin role)
73. `/admin/audit` (`AuditLogPage` — admin role)
74. `/admin/backup` (`BackupPage` — admin role)

---

## 3. Baseline Measurements (Pre-Implementation)

### Automated Gates
- `npx tsc --noEmit`: **PASS** (0 errors)
- `npm run guards`: **PASS**
- `npx vitest run`: **PASS** (28 test files, 286 tests)
- `npx vite build`: **PASS** (2.38s)
- Baseline Visuals (`docs/ux/before/`): **176 PNGs captured** (2 locales x 4 viewports x 22 routes)

### Baseline Performance (`node scripts/qa-perf.mjs`)
| Surface / Run | LCP | CLSwin | INP | Status |
|---|---|---|---|---|
| `desktop/home` (cold / warm) | 1752ms / 1348ms | 0.0002 / 0 | 192ms / 104ms | PASS |
| `desktop/catalog` (cold / warm) | 1772ms / **2748ms** | 0.0878 / 0.0662 | 72ms / 64ms | **FAIL (warm LCP > 2500ms)** |
| `desktop/product` (cold / warm) | 2016ms / 1544ms | 0.0002 / 0 | - | PASS |
| `desktop/cart` (cold / warm) | 1432ms / 1364ms | 0.0002 / 0 | - | PASS |
| `desktop/checkout` (cold / warm) | 1432ms / 1012ms | 0.0002 / 0 | - | PASS |
| `desktop/login` (cold / warm) | 1380ms / 1032ms | 0.0003 / 0 | - | PASS |
| `desktop/admin` (cold / warm) | 1236ms / 1200ms | 0.0389 / 0.0257 | - | PASS |
| `mobile/home` (cold / warm) | 1632ms / 1096ms | 0.0016 / 0 | - | PASS |
| `mobile/catalog` (cold / warm) | 424ms / 2372ms | 0.0016 / 0 | - | PASS |
| `mobile/product` (cold / warm) | 2004ms / 1476ms | 0.0040 / 0.0040 | - | PASS |

---

## 4. Existing Interaction Audit Findings

1. **WS01 — Motion Foundation**: `src/lib/motion.ts` defines minimal durations/easing and basic container/item variants, missing unified spring presets, timing bands (100-150ms / 180-240ms / 240-320ms / 300-400ms), and reusable interaction primitives (`CollapseRegion`, `StateFeedbackSwap`, `ViewportReveal`, selection indicators, feedback states). `StaggerItem` hides above-the-fold LCP product cards at `opacity: 0`.
2. **WS02 — Homepage**: Header search/mega-menu lack coordinated `AnimatePresence` transitions; wishlist/compare counter badges lack bump feedback. Hero slides change without subtle staggered entrance choreography for text/CTAs. `DailyOfferCard` & `HomeBelowFold` category cards use `scale-[1.04]` hover zoom (exceeding 1.03 ceiling) and `HomeProductRails` remounts `ProductGrid` via `staggerKey` without desktop rail scroll controls.
3. **WS03 — Product & Catalog**: `ProductCard` uses `scale-[1.04]` zoom; wishlist/compare/add-to-cart lack tactile state transitions and price-change visual feedback. `CatalogBrowser` hits `2748ms` warm LCP and `0.0878` CLS due to `opacity: 0` card entrance + toolbar/filter-chip height shifts and un-indicated `isPlaceholderData` background fetches. `FilterSidebar` and `ProductPage` `<details>` accordions snap open/closed; variant chips and sticky mobile CTA lack coordinated motion.
4. **WS04 — Cart & Checkout**: Cart line items and coupon feedback mount/unmount abruptly; free-shipping bar animates layout `width` instead of compositor `scaleX`. Checkout step accordions and radio cards snap; duplicate submit/error feedback can be tightened while preserving `OrderTimeline` `width: calc(...)` contract for E2E checks.
5. **WS05 — Customer Account**: `AccountLayout` `<Outlet />` lacks route transition; `OrdersPage` lacks expandable inline order summaries; `NotificationsPage` read/unread & preference save states and `LiveChatWidget` open/close/messages lack coordinated motion.
6. **WS06 — Admin Experience**: `AdminSidebar` sub-groups and sub-views use HTML `hidden` (abrupt snap); `DataTable` lacks inline background-fetch progress indicator and expandable row details; bulk action bars and `StickySaveBar` pop in/out without enter/exit motion or saved state confirmation; dashboard period/custom filter drawer snaps.
7. **WS07 & WS08 — Global Polish & Realtime**: UI primitives (`button`, `input`, `switch`, `checkbox`, `tabs`, `dialog`, `sheet`, `tooltip`, `dropdown-menu`) need harmonized interactive states (`hover`, `pressed`, `focus-visible`, `pending`, `success`, `error`) without double transitions. `NotificationBell`, `AdminLayout` live transport indicator, `ProductPage`, `TrackOrderPage`, and `ChatsPage` need crisp, restrained realtime visual feedback distinguishing cross-tab `BroadcastChannel` sync from WebSocket transport.

---

## 5. Workstream Status

| Workstream | Status | Notes |
|---|---|---|
| WS01 — Global Motion Foundation | DONE | Timing bands (`100-400ms`), `LUMEX_SPRING`, reusable variants, `StaggerList`/`PageTransition` upgrades, `MotionPrimitives.tsx` |
| WS02 — Storefront Homepage | DONE | Animated header counters/search/mega-menu, hero slide choreography + swipe drag, `DailyOfferCard` & `HomeBelowFold` reveals/rails |
| WS03 — Product & Catalog | DONE | ProductCard `<= 1.03` zoom + price flash + ATC feedback, non-remounting CatalogBrowser + `InlineProgressTrack`, `CollapseRegion` filters/accordions, `ProductGallery` shared ring + lightbox crossfade, `QuantityStepper` pop, sticky bar transition |
| WS04 — Cart & Checkout | DONE | Animated `CartDrawer`/`CartPage` rows & GPU `scaleX` shipping bar, coupon `CollapseRegion`, animated `CheckoutPage` steps with keyboard focus preservation, `OrderConfirmationPage` spring badge, expandable `OrderTimeline` history (preserving `calc()` width contract) |
| WS05 — Customer Account | DONE | Subtle `<PageTransition>` account sub-navigation, `OrdersPage` sliding filter pill + expandable inline order summary (`CollapseRegion`), `AddressesPage` `AnimatePresence` card transitions, `NotificationsPage` & `ProfilePage` & `PasswordPage` saved feedback + read/unread transitions, `WishlistPage` empty/grid fade, auth error `PresenceFade`, `FloatingContactWidget` & `LiveChatWidget` animated panel + messages |
| WS06 — Complete Admin Experience | IN PROGRESS | Inspecting admin shell, dashboard charts, data tables, editors, and all admin modules |
| WS07 — Global Interaction Polish | PENDING | |
| WS08 — Realtime Visual Feedback | PENDING | |
| WS09 — Performance, A11y & Verification | PENDING | |

---

## 6. Modified Files Log

### WS01 — Global Motion Foundation
- `src/lib/motion.ts`
- `src/components/common/StaggerList.tsx`
- `src/components/common/PageTransition.tsx`
- `src/components/common/MotionPrimitives.tsx` (new)
- `src/lib/__tests__/motion.test.tsx` (new)

### WS02 — Storefront Homepage
- `src/components/layout/Header.tsx`
- `src/components/home/HeroCarousel.tsx`
- `src/components/home/DailyOfferCard.tsx`
- `src/components/home/HomeBelowFold.tsx`

### WS03 — Product & Catalog
- `src/components/product/ProductGrid.tsx`
- `src/components/product/ProductCard.tsx`
- `src/components/catalog/CatalogBrowser.tsx`
- `src/components/catalog/CatalogToolbar.tsx`
- `src/components/catalog/FilterSidebar.tsx`
- `src/components/catalog/ActiveFilterChips.tsx`
- `src/components/common/QuantityStepper.tsx`
- `src/components/product/ProductGallery.tsx`
- `src/app/public/ProductPage.tsx`

### WS04 — Cart & Checkout
- `src/components/cart/CartDrawer.tsx`
- `src/app/public/CartPage.tsx`
- `src/app/public/CheckoutPage.tsx`
- `src/app/public/OrderConfirmationPage.tsx`
- `src/components/order/OrderTimeline.tsx`
- `src/app/public/TrackOrderPage.tsx`

### WS05 — Customer Account
- `src/app/public/account/AccountLayout.tsx`
- `src/app/public/account/OrdersPage.tsx`
- `src/app/public/account/AddressesPage.tsx`
- `src/app/public/account/NotificationsPage.tsx`
- `src/app/public/account/ProfilePage.tsx`
- `src/app/public/account/PasswordPage.tsx`
- `src/app/public/WishlistPage.tsx`
- `src/app/public/LoginPage.tsx`
- `src/app/public/RegisterPage.tsx`
- `src/app/public/ForgotPasswordPage.tsx`
- `src/components/auth/PasswordStrengthHint.tsx`
- `src/components/communication/FloatingContactWidget.tsx`
- `src/components/communication/LiveChatWidget.tsx`

---

## 7. Verification & Test Results

- **Baseline**: `tsc` PASS, `guards` PASS, `vitest` PASS (28 files, 286 tests), `vite build` PASS (2.38s), 176 `before/` PNGs captured.
- **WS01**: `npx tsc --noEmit && npm run guards && npx vitest run src/lib/__tests__/motion.test.tsx && npx vite build` -> **PASS** (4 new motion tests pass).
- **WS02**: `npx tsc --noEmit && npm run guards && npx vitest run src/components/layout/__tests__/Header.test.tsx src/lib/__tests__/motion.test.tsx && npx vite build` -> **PASS**.
- **WS03**: `npx tsc --noEmit && npm run guards && npx vitest run && npx vite build` -> **PASS** (full 29 test files, 290 tests pass; build 2.43s).
- **WS04**: `npx tsc --noEmit && npm run guards && npx vitest run && npx vite build` -> **PASS** (full 29 test files, 290 tests pass; build 2.45s).
- **WS05**: `npx tsc --noEmit && npm run guards && npx vitest run && npx vite build` -> **PASS** (full 29 test files, 290 tests pass; build 2.25s).

---

## 8. Remaining Blockers

- **Git Safety Tag**: No `.git` repository exists in `/app/applet`. Tracked as non-applicable in this sandboxed environment; `docs/ux/before/` stores the full visual baseline.
