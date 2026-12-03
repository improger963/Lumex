# LUMEX Functional v2 & E-Commerce Hardening — Summary

## 1. Completed Phases
- **Phase A (Audit & Hardening)**:
  - Raised `paginate()` `MAX_PAGE_SIZE` to `1000` across products, orders, categories, brands, users, coupons, and audit logs.
  - Added missing `hy` + `ru` i18n keys (`toast.orderPlaced`, `toast.open`, `checkout.paymentMethodLabel`, `authExtra.*`, `cartExtra.*`, `checkoutExtra.*`, `productExtra.*`, `searchExtra.*`, `wishlist.*`, `compare.*`, `trust.*`, `accountExtra.*`, `adminExtra.*`).
  - Replaced hardcoded/unsecured routes with `RequireAdminRole` RBAC enforcement (`manager` vs `admin` across both UI routes and `mockApi` / `mockApiExtensions` server boundary).
  - Non-destructive IndexedDB migration (`DB_VERSION = 5`, `SEED_VERSION = 9`) preserving existing users, sessions, orders, and carts.
- **Phase B (Cart, Checkout, Payments, Invoices & Stock Ledger)**:
  - Atomic order placement decrements product/variant stock and logs `StockMovement` (`order`, `cancel`, `restock`, `correction`, `return`).
  - Cart line validation (`validateCartLines`) warns on price changes, reduced stock, out-of-stock, or inactive items.
  - Added checkout optional account creation, structured courier address fields, shipping methods + free-shipping threshold + included VAT breakdown, `/payment-simulator/:orderId`, and printable `/invoice/:orderId`.
  - Fixed empty-cart redirect race condition in `CheckoutPage.tsx` (`orderCompletedRef`) after order completion and cart clearing.
- **Phase C (Storefront Discovery & Trust)**:
  - Cross-script smart search (`src/lib/search.ts`) with Armenian/Russian transliteration, QWERTY layout swap, and Levenshtein fuzzy matching, plus header autocomplete suggestions and recent searches.
  - Persistent Wishlist (`/wishlist`), 4-product spec Compare table (`/compare`), Product Variants, Reviews & Ratings, Back-in-Stock notification, Quick Order modal, "Frequently Bought Together" bundle, Callback request dialog, Newsletter signup, FAQ (`/faq`), and `sitemap.xml` generation (`scripts/generate-sitemap.mjs`).
- **Phase D (Admin Workspace)**:
  - Upgraded `DashboardPage` (7/30/90-day period toggle, AOV KPI, pending moderation notice, top products, recent pending orders), `ProductsListPage` (inline price/stock editing, duplicate, bulk category/brand/discount actions, CSV export & validated CSV import), `OrdersListPage` & `OrderDetailPage` (`packed`/`returned` statuses, status timeline, payment status actions, invoice link, CSV export), `CouponsPage` (`usageLimit`/`perUserLimit`), `UsersPage` (LTV), `ProductFormPage` (`variants` + `lowStockThreshold`), and `SettingsPage` (shipping methods, payment methods, VAT rate, free shipping threshold, default low-stock threshold).
  - Added `InventoryPage` (`/admin/inventory`), `PromoRulesPage` (`/admin/promo-rules`), `ModerationPage` (`/admin/moderation`), `AuditLogPage` (`/admin/audit`), and `BackupPage` (`/admin/backup`).

## 2. Verification Results (Latest Run)
- `npm run lint` (`tsc --noEmit`): 0 errors (exit 0).
- `npm run build` (`vite build` + `prebuild` sitemap generator): built cleanly (exit 0).
- `npm test` (`vitest run`): **4 test files passed, 17 tests passed** (`pricing.test.ts` 4 tests, `search.test.ts` 4 tests, `CartCoupon.test.tsx` 1 test, `mockApi.test.ts` 8 tests).
- `npm run test:e2e` (`node scripts/run-e2e.mjs`): **8 end-to-end assertions passed** (guest landing, `hy`/`ru` toggle, smart search, wishlist & compare, catalog -> product -> cart -> COD checkout -> order confirmation -> invoice -> track order, manager RBAC `/admin/audit` -> `/403`, admin inline price edit, orders CSV download, and 0 horizontal overflow on desktop `1280x800` & mobile `375x812`, with 0 `pageerror` and 0 app `console.error`).
- API contract documented in `/docs/API_CONTRACT.md`.
