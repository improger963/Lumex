# LUMEX API Contract & Functional Specification v2

All frontend hooks and components consume a single API boundary (`api` exported from `src/services/apiClient.ts`), currently backed by IndexedDB (`src/services/db.ts` schema v5, `src/services/seed.ts` seed v9) via `src/services/mockApi.ts` and `src/services/mockApiExtensions.ts`.

---

## 1. IndexedDB Schema & Non-Destructive Seeding

- **Database**: `lumex-db` (`DB_VERSION = 5`, `SEED_VERSION = 9`)
- **Object Stores**:
  - `products` (`keyPath: 'id'`, indexes: `by-slug`, `by-category`, `by-brand`, `by-active`, `by-internalCode`)
  - `categories` (`keyPath: 'id'`, indexes: `by-slug`, `by-parent`)
  - `brands` (`keyPath: 'id'`, index: `by-slug`)
  - `orders` (`keyPath: 'id'`, indexes: `by-user`, `by-status`, `by-created`)
  - `users` (`keyPath: 'id'`, index: `by-email`)
  - `addresses` (`keyPath: 'id'`, index: `by-user`)
  - `coupons` (`keyPath: 'id'`, index: `by-code`)
  - `sessions` (`keyPath: 'token'`, index: `by-user`)
  - `settings` (`keyPath: 'id'`)
  - `wishlist` (`keyPath: 'id'`, index: `by-user`)
  - `reviews` (`keyPath: 'id'`, indexes: `by-product`, `by-user`, `by-status`)
  - `stockMovements` (`keyPath: 'id'`, indexes: `by-product`, `by-created`)
  - `promoRules` (`keyPath: 'id'`, index: `by-active`)
  - `auditLogs` (`keyPath: 'id'`, indexes: `by-actor`, `by-entity`, `by-created`)
  - `backInStock` (`keyPath: 'id'`, index: `by-product`)
  - `callbacks` (`keyPath: 'id'`, index: `by-status`)
  - `newsletter` (`keyPath: 'id'`, index: `by-email`)
  - `meta` (`keyPath: 'key'`)
- **Pagination Cap**: `MAX_PAGE_SIZE = 1000` (clamped cleanly in `paginate()`).
- **Order IDs**: Monotonic collision-safe `ORD-#####` counter stored in `meta.nextOrderNumber`.

---

## 2. Role-Based Access Control (RBAC) & `ApiError` Codes

- **Roles**: `guest` (no session), `customer`, `manager`, `admin`.
- **RBAC Enforcement**:
  - `requireSession()` verifies valid non-expired token + non-blocked user (`401 UNAUTHORIZED`, `403 USER_BLOCKED`).
  - `requireAuthorizedSession(allowed)` enforces exact role membership (`403 FORBIDDEN`).
  - `manager` can manage catalog, orders, inventory, discounts, promo rules, and moderation, while **admin-only** endpoints reject `manager` with `403 FORBIDDEN`:
    - `adminGetUsers`, `adminGetUserOrderCounts`, `adminGetUserOrderStats`, `adminUpdateUserRole`, `adminToggleUserBlock`, `adminDeleteUser`
    - `adminUpdateSettings`
    - `adminGetAuditLogs`
    - `adminExportDatabase`, `adminImportDatabase`
- **Common Error Codes (`ApiError`)**:
  - `400`: `INVALID_PAYLOAD`, `INVALID_STATUS_TRANSITION`, `INVALID_BACKUP`, `VALIDATION_ERROR`
  - `401`: `UNAUTHORIZED`, `INVALID_CREDENTIALS`, `INVALID_PASSWORD`
  - `403`: `FORBIDDEN`, `USER_BLOCKED`, `PHONE_MISMATCH`, `SELF_ACTION_FORBIDDEN`, `LAST_ADMIN_FORBIDDEN`
  - `404`: `NOT_FOUND`
  - `409`: `EMAIL_EXISTS`, `PHONE_EXISTS`, `SLUG_EXISTS`, `SKU_EXISTS`, `COUPON_EXISTS`, `REVIEW_EXISTS`, `OUT_OF_STOCK`, `CATEGORY_IN_USE`, `BRAND_IN_USE`
  - `429`: `RATE_LIMITED` (5 failed logins within 5 minutes -> 60s lockout)

---

## 3. API Endpoints Reference (`api.*`)

### A. Public Catalog, Search & Storefront
- `api.getProducts(params?: GetProductsParams): Promise<Paginated<PublicProduct>>` — Strips private wholesale fields (`cost`, `markupPercent`, `marginPercent`, `profit`) and applies active `PromoRule` & `ProductDiscount` pricing.
- `api.getProduct(slug: string): Promise<PublicProduct>`
- `api.getProductsByIds(ids: string[]): Promise<PublicProduct[]>`
- `api.getCategories(): Promise<Category[]>`
- `api.getBrands(): Promise<Brand[]>`
- `api.getRelatedProducts(productId: string, limit?: number): Promise<PublicProduct[]>`
- `api.getSearchSuggestions(query: string): Promise<{ products: PublicProduct[]; categories: Category[]; brands: Brand[] }>` — Cross-script (`hy` <-> Latin, `ru` <-> Latin, QWERTY keyboard-layout swap) + Levenshtein fuzzy matching.
- `api.getPromoRules(): Promise<PromoRule[]>`
- `api.adminGetSettings(): Promise<StoreSettings>` — Returns public store settings for guests/customers (omits `defaultMarkupPercent`) and full settings for staff.

### B. Cart Validation, Coupons, Checkout & Orders
- `api.validateCartLines(lines: Array<{ productId: string; variantId?: string; qty: number; expectedPrice?: number }>): Promise<CartValidationResult>`
- `api.validateCoupon(code: string, subtotal: number): Promise<CouponValidationResult>` — Validates active status, expiry, `minSubtotal`, `usageLimit`, and `perUserLimit`.
- `api.createOrder(payload: CreateOrderPayload): Promise<Order>` — Atomic IndexedDB read-write transaction: verifies product/variant stock, computes authoritative prices (product discounts + promo rules + coupon + shipping + VAT), decrements stock, increments coupon usage, appends `StockMovement` (`reason: 'order'`), and initializes `statusHistory`.
- `api.getOrder(orderId: string, phone: string): Promise<Order>` — Guest lookup requiring full normalized phone match or 4-digit suffix match.
- `api.simulateOrderPayment(orderId: string, params: { outcome: 'paid' | 'failed'; phone?: string }): Promise<Order>` — Online payment simulator (`idram`, `telcell`, `arca_online`).

### C. Authentication, Profile & Customer Account
- `api.login({ email, password }): Promise<AuthResponse>` — PBKDF2-SHA256 verification + 5-attempt rate limiter.
- `api.register({ name, email, phone, password }): Promise<AuthResponse>`
- `api.me(): Promise<User | null>`
- `api.logout(): Promise<void>`
- `api.changePassword({ currentPassword, newPassword }): Promise<void>`
- `api.requestPasswordReset(email: string): Promise<{ ok: true }>`
- `api.updateProfile({ name, phone, email }): Promise<User>`
- `api.deleteMyAccount(password: string): Promise<{ ok: true }>`
- `api.getMyOrders(): Promise<Order[]>`
- `api.getMyOrder(id: string): Promise<Order>`
- `api.cancelMyOrder(id: string): Promise<Order>` — Allowed on `new` / `confirmed`, atomically restores stock + records `StockMovement` (`reason: 'cancel'`).
- `api.getMyAddresses(): Promise<Address[]>`
- `api.createAddress(payload): Promise<Address>`
- `api.updateAddress(id, payload): Promise<Address>`
- `api.deleteAddress(id: string): Promise<void>`
- `api.setDefaultAddress(id: string): Promise<Address>`

### D. Engagement (Wishlist, Reviews, Back-in-Stock, Callbacks, Newsletter)
- `api.getWishlist(ownerKey: string): Promise<string[]>`
- `api.toggleWishlist(ownerKey: string, productId: string): Promise<{ added: boolean; ids: string[] }>`
- `api.mergeWishlist(guestKey: string, userId: string): Promise<string[]>`
- `api.getProductReviews(productId: string): Promise<ProductReview[]>`
- `api.createProductReview({ productId, rating, title?, comment }): Promise<ProductReview>` — Requires auth, checks `verifiedPurchase`, enforces 1 review per user per product (`REVIEW_EXISTS`).
- `api.subscribeBackInStock({ productId, email, phone? }): Promise<BackInStockSubscription>`
- `api.createCallbackRequest({ name, phone, note? }): Promise<CallbackRequest>`
- `api.subscribeNewsletter(email: string): Promise<{ id: string; email: string; subscribedAt: string }>`

### E. Admin & Manager Workspace
- **Products & Bulk Ops**: `adminGetProducts`, `adminGetProduct`, `adminCreateProduct`, `adminUpdateProduct`, `adminDeleteProduct`, `adminToggleProduct`, `adminDuplicateProduct`, `adminBulkToggleProducts`, `adminBulkUpdateMarkup`, `adminBulkUpdateProducts`, `adminBulkDeleteProducts`, `adminImportProductsCsv`, `adminGetOrderProductIds`
- **Categories & Brands**: `adminCreateCategory`, `adminUpdateCategory`, `adminDeleteCategory`, `adminReorderCategories`, `adminCreateBrand`, `adminUpdateBrand`, `adminDeleteBrand`
- **Orders & Payments**: `adminGetOrders`, `adminGetOrder`, `adminUpdateOrderStatus`, `adminUpdateOrderNote`, `adminCancelOrder`, `adminBulkUpdateOrderStatus`, `adminUpdateOrderPaymentStatus`
- **Inventory & Pricing**: `adminAdjustStock`, `adminGetStockMovements`, `adminUpdateLowStockThreshold`, `adminGetDiscounts`, `adminBulkToggleDiscount`, `adminBulkDeleteDiscount`, `adminCreatePromoRule`, `adminUpdatePromoRule`, `adminDeletePromoRule`, `adminGetCoupons`, `adminGetCouponUsage`, `adminCreateCoupon`, `adminUpdateCoupon`, `adminDeleteCoupon`
- **Moderation**: `adminGetReviews`, `adminModerateReview`, `adminGetBackInStock`, `adminMarkBackInStockNotified`, `adminGetCallbacks`, `adminHandleCallback`, `adminGetNewsletterSubscribers`
- **Analytics**: `adminGetStats({ days?: number })` — Supports `7`, `30`, `90` day periods, returns KPI revenue, AOV, low-stock count, moderation pending counts, daily revenue series, `topProducts`, and `recentPendingOrders`.
- **Admin-Only Governance**: `adminGetUsers`, `adminGetUserOrderCounts`, `adminGetUserOrderStats`, `adminUpdateUserRole`, `adminToggleUserBlock`, `adminDeleteUser`, `adminUpdateSettings`, `adminGetAuditLogs`, `adminExportDatabase`, `adminImportDatabase`.
