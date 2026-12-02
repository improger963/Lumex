# PHASE 5 NOTES — Admin Panel (LUMEX)

## 1. Admin Capabilities Matrix (`admin` vs `manager`)

| Section / Route | Capability | `admin` | `manager` | Enforcement |
|---|---|---|---|---|
| `/admin/login` | Staff login (blocked users rejected with `403 USER_BLOCKED`) | Yes | Yes | UI + `login` |
| `/admin` | Dashboard stats (30d vs prev 30d), 30d Revenue chart, Low stock alert, Recent 5 orders | Yes | Yes | `AdminLayout` + `adminGetStats` |
| `/admin/products` | List, search, filters, sort, virtualized table, inline toggle, bulk actions, delete | Yes | Yes | `AdminLayout` + `admin*Product*` |
| `/admin/products/new`, `/admin/products/:id(/edit)` | Bilingual CRUD, auto-slug, 1–6 images, specs, collapsible SEO, unsaved guard | Yes | Yes | `AdminLayout` + `adminCreate/UpdateProduct` |
| `/admin/categories` | Expandable 2-level tree, sibling reorder, CRUD, in-use delete protection | Yes | Yes | `AdminLayout` + `admin*Category*` |
| `/admin/brands` | Search, logo upload, CRUD, in-use delete protection | Yes | Yes | `AdminLayout` + `admin*Brand*` |
| `/admin/orders` | Filters (status/search/date), CSV export, sort, inline & bulk status transitions | Yes | Yes | `AdminLayout` + `admin*Order*` |
| `/admin/orders/:id` | Printable invoice (`@media print`), timeline, forward transitions, internal note, cancel + stock restore | Yes | Yes | `AdminLayout` + `adminUpdateOrder*` / `adminCancelOrder` |
| `/admin/coupons` | Search, `?new=1` quick modal, usage stats, inline toggle, CRUD | Yes | Yes | `AdminLayout` + `admin*Coupon*` |
| `/admin/users` | Search/filter, role change, block/unblock, delete (`SELF_ACTION` + `LAST_ADMIN` guards) | Yes | No (redirect `/admin` + toast) | `RequireAdminRole` + `requireRole(['admin'])` |
| `/admin/settings` | Store info (HY/RU), shipping regions/rates, social links (live storefront sync) | Yes | No (redirect `/admin` + toast) | `RequireAdminRole` + `adminUpdateSettings` |

## 2. Database & Seed Updates
- **IndexedDB (`src/services/db.ts`)**: Bumped `DB_VERSION` to `3` and added `settings` object store (`keyPath: 'id'`). Existing stores are preserved on upgrade without clearing user data.
- **Seed (`src/services/seed.ts`)**: Exported `buildDefaultStoreSettings()`, added `order` index to categories, and initialized the `'default'` record in `settings`.

## 3. Mock API Additions & Extensions (`src/services/mockApi.ts`)
- **Session & Role Guards**: `requireSession()` verifies token expiration and rejects blocked users (`403 USER_BLOCKED`); `requireRole()` enforces `admin` vs `manager` permissions on every admin endpoint.
- **Settings**: `adminGetSettings()` (publicly readable for Footer, Contact, Checkout shipping), `adminUpdateSettings(payload)` (`admin` only).
- **Products**: `adminGetProduct(id)`, `adminBulkToggleProducts(ids, active)`, `adminBulkDeleteProducts(ids)`, `adminGetOrderProductIds()`; `adminCreateProduct`/`adminUpdateProduct` enforce unique `slug` (`SLUG_TAKEN`), unique `sku` (`SKU_TAKEN`), and `oldPrice > price` (`INVALID_OLD_PRICE`).
- **Categories**: `adminCreateCategory`, `adminUpdateCategory` (max depth 2), `adminDeleteCategory` (`CATEGORY_IN_USE`), `adminReorderCategories(parentId, orderedIds)`.
- **Brands**: `adminCreateBrand`, `adminUpdateBrand`, `adminDeleteBrand` (`BRAND_IN_USE`).
- **Orders**: Extended `adminGetOrders` with `from`, `to`, `sort`; added `adminUpdateOrderNote`, `adminCancelOrder` (atomic stock restoration + audit note), `adminBulkUpdateOrderStatus`, and `ALLOWED_ORDER_TRANSITIONS` validation.
- **Users (`admin` only)**: Extended `adminGetUsers` with `status`; added `adminGetUserOrderCounts`, `adminUpdateUserRole`, `adminToggleUserBlock` (revokes sessions), `adminDeleteUser`; all mutations enforce `SELF_ACTION` and `LAST_ADMIN`.
- **Coupons & Stats**: Added `adminGetCouponUsage()`; extended `adminGetStats()` with `revenue30dPrev`, `orders30dPrev`, nested `products` (`total`, `active`, `inactive`, `lowStock`) and `users` (`total`, `newThisMonth`), and 30-day revenue buckets.

## 4. Components, Pages, Routing & i18n
- **Shared Admin Components (`src/components/admin/`)**:
  - `AdminPageHeader`, `StatsCard`, `StatusBadge`, `EmptyStateAdmin`, `ConfirmDialog`, `TablePagination`, `DataTable` (TanStack Table v8 + TanStack Virtual v3), `BilingualInput`, `ImageUploader`, `SpecEditor`, `RequireAdminRole`.
- **UI & Layout**:
  - Added `@base-ui/react/switch` (`src/components/ui/switch.tsx`).
  - Added responsive mobile drawer (`Sheet`) to `AdminSidebar.tsx` and `AdminLayout.tsx`.
  - Added `@media print` rules in `src/index.css` hiding admin chrome during invoice printing.
- **Admin Pages (`src/app/admin/`)**:
  - `DashboardPage`, `ProductsListPage`, `ProductFormPage`, `CategoriesPage`, `BrandsPage`, `OrdersListPage`, `OrderDetailPage`, `CouponsPage`, `UsersPage`, `SettingsPage`.
- **Public Storefront Integration**:
  - Connected `Footer.tsx`, `ContactPage.tsx`, and `CheckoutPage.tsx` (shipping region fees & `freeAbove`) to live `useStoreSettings()`.
- **Routing (`src/router.tsx`)**:
  - Added `/admin/products/:id` alias alongside `/admin/products/:id/edit`.
  - Wrapped `/admin/users` and `/admin/settings` with `<RequireAdminRole allowed={['admin']}>`.
- **i18n (`src/lib/i18n.ts`)**:
  - Added complete Armenian (`hy`) and Russian (`ru`) translations under `admin.*` (`login`, `guard`, `common`, `dashboard`, `products`, `categories`, `brands`, `orders`, `users`, `coupons`, `settings`).

## 5. Bundle Sizes (Before vs After Phase 5)
- **Before Phase 5 (Phase 4 Baseline)**:
  - Main JS (`dist/assets/index-CiLa7f06.js`): `1,233.31 kB` (`381.76 kB` gzip)
  - Main CSS (`dist/assets/index-BNSIhX8w.css`): `96.49 kB` (`15.90 kB` gzip)
  - `AdminLayout-KP8dLp_-.js`: `8.48 kB` (`2.52 kB` gzip)
  - `AdminLoginPage-fRm5mFkQ.js`: `4.01 kB` (`1.30 kB` gzip)
  - Admin placeholder page chunks: `~0.33–0.48 kB` each
- **After Phase 5 (`npm run build`)**:
  - Main JS (`dist/assets/index-1mE1Dbiv.js`): `1,282.08 kB` (`394.61 kB` gzip)
  - Main CSS (`dist/assets/index-CLhGp7v2.css`): `102.71 kB` (`16.66 kB` gzip)
  - Lazy Admin Chunks:
    - `AdminLayout`: `9.13 kB` (`2.65 kB` gzip)
    - `AdminLoginPage`: `4.29 kB` (`1.35 kB` gzip)
    - `DashboardPage` (includes Recharts): `444.27 kB` (`126.06 kB` gzip)
    - `DataTable` (TanStack Table + Virtual): `89.96 kB` (`24.70 kB` gzip)
    - `ProductFormPage`: `30.87 kB` (`6.72 kB` gzip)
    - `ProductsListPage`: `17.25 kB` (`4.20 kB` gzip)
    - `CategoriesPage`: `16.82 kB` (`4.10 kB` gzip)
    - `OrderDetailPage`: `16.05 kB` (`3.53 kB` gzip)
    - `OrdersListPage`: `13.62 kB` (`3.97 kB` gzip)
    - `SettingsPage`: `13.50 kB` (`2.98 kB` gzip)
    - `CouponsPage`: `12.66 kB` (`3.15 kB` gzip)
    - `BrandsPage`: `11.78 kB` (`3.18 kB` gzip)
    - `UsersPage`: `11.00 kB` (`3.02 kB` gzip)
