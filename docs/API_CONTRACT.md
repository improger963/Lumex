# LUMEX API Contract & Functional Specification v2

All frontend hooks and components consume a single API boundary (`api` exported from `src/services/apiClient.ts`), currently backed by IndexedDB (`src/services/db.ts` schema v6, `src/services/seed.ts` seed v10) via `src/services/mockApi.ts`, `src/services/mockApiExtensions.ts`, and `src/services/mockApiCommunication.ts`.

---

## 1. IndexedDB Schema & Non-Destructive Seeding

- **Database**: `lumex_db` (`DB_VERSION = 6`, `SEED_VERSION = 10`)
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
  - `backInStock` (`keyPath: 'id'`, indexes: `by-product`, `by-email`)
  - `callbacks` (`keyPath: 'id'`, indexes: `by-status`, `by-created`)
  - `newsletter` (`keyPath: 'email'`)
  - `outbox` (`keyPath: 'id'`, indexes: `by-created`, `by-channel`, `by-status`, `by-template`, `by-user`, `by-recipient`)
  - `notificationTemplates` (`keyPath: 'key'`)
  - `notificationPreferences` (`keyPath: 'id'`, indexes: `by-user`, `by-email`, `by-phone`)
  - `inAppNotifications` (`keyPath: 'id'`, indexes: `by-created`, `by-user`, `by-email`, `by-visitor`)
  - `chatConversations` (`keyPath: 'id'`, indexes: `by-visitor`, `by-status`, `by-updated`)
  - `chatMessages` (`keyPath: 'id'`, indexes: `by-conversation`, `by-created`)
  - `meta` (`keyPath: 'key'`)
- **Pagination Cap**: `MAX_PAGE_SIZE = 1000` (clamped cleanly in `paginate()`).
- **Order IDs**: Monotonic collision-safe `ORD-#####` counter stored in `meta.nextOrderNumber`.

---

## 2. Role-Based Access Control (RBAC) & `ApiError` Codes

- **Roles**: `guest` (no session), `customer`, `manager`, `admin`.
- **RBAC Enforcement**:
  - `requireSession()` verifies valid non-expired token + non-blocked user (`401 UNAUTHORIZED`, `403 USER_BLOCKED`).
  - `requireAuthorizedSession(allowed)` enforces exact role membership (`403 FORBIDDEN`).
  - `manager` can manage catalog, orders, inventory, discounts, promo rules, moderation, outbox viewing/resending, and live chat support, while **admin-only** endpoints reject `manager` with `403 FORBIDDEN`:
    - `adminGetUsers`, `adminGetUserOrderCounts`, `adminGetUserOrderStats`, `adminUpdateUserRole`, `adminToggleUserBlock`, `adminDeleteUser`
    - `adminUpdateSettings`
    - `adminUpdateNotificationTemplate`
    - `adminGetAuditLogs`
    - `adminExportDatabase`, `adminImportDatabase`
- **Common Error Codes (`ApiError`)**:
  - `400`: `INVALID_PAYLOAD`, `INVALID_STATUS_TRANSITION`, `INVALID_BACKUP`, `VALIDATION_ERROR`
  - `401`: `UNAUTHORIZED`, `INVALID_CREDENTIALS`, `INVALID_PASSWORD`
  - `403`: `FORBIDDEN`, `USER_BLOCKED`, `PHONE_MISMATCH`, `SELF_ACTION_FORBIDDEN`, `LAST_ADMIN_FORBIDDEN`
  - `404`: `NOT_FOUND`
  - `409`: `EMAIL_EXISTS`, `PHONE_EXISTS`, `SLUG_EXISTS`, `SKU_EXISTS`, `COUPON_EXISTS`, `REVIEW_EXISTS`, `OUT_OF_STOCK`, `CATEGORY_IN_USE`, `BRAND_IN_USE`, `VERSION_CONFLICT` (includes `{ expectedVersion, currentVersion, latest }`)
  - `429`: `RATE_LIMITED` (5 failed logins within 5 minutes -> 60s lockout)

---

## 3. API Endpoints Reference (`api.*`)

### A. Public Catalog, Search & Storefront
- `api.getProducts(params?: GetProductsParams): Promise<Paginated<PublicProduct>>` — Strips private wholesale fields (`cost`, `markupPercent`, `marginPercent`, `profit`) and applies active `PromoRule` & `ProductDiscount` pricing.
- `api.getProduct(slug: string, options?: { allowInactivePreview?: boolean }): Promise<PublicProduct>` — Throws `404 NOT_FOUND` for inactive/missing products unless `allowInactivePreview` is set AND caller holds an active `admin`/`manager` session.
- `api.getSitemapEntries(): Promise<SitemapEntry[]>` — Live sitemap source list of public static pages, categories, brands, and active products.
- `api.getProductsByIds(ids: string[]): Promise<PublicProduct[]>`
- `api.getCategories(): Promise<Category[]>`
- `api.getBrands(): Promise<Brand[]>`
- `api.getRelatedProducts(productId: string, limit?: number): Promise<PublicProduct[]>`
- `api.getSearchSuggestions(query: string): Promise<{ products: PublicProduct[]; categories: Category[]; brands: Brand[] }>` — Cross-script (`hy` <-> Latin, `ru` <-> Latin, QWERTY keyboard-layout swap) + Levenshtein fuzzy matching.
- `api.getPromoRules(): Promise<PromoRule[]>`
- `api.adminGetSettings(): Promise<StoreSettings>` — Returns public store settings for guests/customers (omits `defaultMarkupPercent`) and full settings for staff.

### B. Cart Validation, Coupons, Checkout & Orders
- `api.validateCartLines(lines: Array<{ productId: string; variantId?: string; qty: number; expectedPrice?: number }>): Promise<CartValidationResult>`
- `api.validateCoupon(code: string, subtotal: number): Promise<CouponValidationResult>` — Validates active status, `startsAt`, expiry, `minSubtotal`, `usageLimit`, and `perUserLimit`.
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
- **Products & Bulk Ops**: `adminGetProducts`, `adminGetProduct`, `adminCreateProduct`, `adminUpdateProduct` (supports `expectedVersion`), `adminDeleteProduct`, `adminRestoreProducts`, `adminToggleProduct`, `adminDuplicateProduct`, `adminBulkToggleProducts`, `adminBulkUpdateMarkup`, `adminBulkUpdateProducts`, `adminBulkDeleteProducts`, `adminValidateProductsCsv`, `adminImportProductsCsv`, `adminGetOrderProductIds`
- **Categories & Brands**: `adminCreateCategory`, `adminUpdateCategory` (`expectedVersion`), `adminDeleteCategory`, `adminReorderCategories` (audited), `adminCreateBrand`, `adminUpdateBrand` (`expectedVersion`), `adminDeleteBrand`
- **Orders & Payments**: `adminGetOrders`, `adminGetOrder`, `adminUpdateOrderStatus` (`expectedVersion`), `adminUpdateOrderNote` (`expectedVersion`, audited), `adminCancelOrder`, `adminBulkUpdateOrderStatus`, `adminUpdateOrderPaymentStatus` (`expectedVersion`)
- **Inventory & Pricing**: `adminAdjustStock`, `adminGetStockMovements`, `adminUpdateLowStockThreshold`, `adminGetDiscounts`, `adminBulkToggleDiscount`, `adminBulkDeleteDiscount`, `adminCreatePromoRule`, `adminUpdatePromoRule` (`expectedVersion`), `adminDeletePromoRule`, `adminGetCoupons`, `adminGetCouponUsage`, `adminCreateCoupon`, `adminUpdateCoupon` (`expectedVersion`), `adminDeleteCoupon`
- **Moderation**: `adminGetReviews`, `adminModerateReview`, `adminGetBackInStock`, `adminMarkBackInStockNotified`, `adminGetCallbacks`, `adminHandleCallback`, `adminGetNewsletterSubscribers`
- **Analytics & Search**: `adminGetStats(period?: 'today' | 7 | 30 | 90 | { from, to })` — Returns KPIs, `conversionProxy`, `topProducts`, `topCategories`, `unreadChats`, `queuedOutbox`, `failedOutbox`, `recentAuditLogs`, and `lowStockProducts`. `adminGlobalSearch(query)` searches products/orders (and users for `admin` only).
- **Admin-Only Governance**: `adminGetUsers`, `adminGetUserOrderCounts`, `adminGetUserOrderStats`, `adminUpdateUserRole`, `adminToggleUserBlock`, `adminUpdateUserNote`, `adminDeleteUser`, `adminUpdateSettings` (`expectedVersion`), `adminUpdateNotificationTemplate` (`expectedVersion`), `adminGetAuditLogs`, `adminExportDatabase`, `adminImportDatabase`.

### F. Communication Pack (Notifications, Outbox, Live Chat, Messengers)
- **Customer Preferences & History (`customer+`)**:
  - `api.getMyNotificationPreferences(): Promise<NotificationPreferences>`
  - `api.updateMyNotificationPreferences(payload: UpdateNotificationPreferencesPayload): Promise<NotificationPreferences>`
  - `api.getMyMessageHistory(): Promise<OutboxMessage[]>`
- **In-App Notification Center (`guest / visitor / customer`)**:
  - `api.getInAppNotifications(params?: { email?: string; visitorId?: string }): Promise<InAppNotification[]>`
  - `api.markInAppNotificationRead(id: string, params?: { email?: string; visitorId?: string }): Promise<InAppNotification>`
  - `api.markAllInAppNotificationsRead(params?: { email?: string; visitorId?: string }): Promise<{ ok: true; count: number }>`
- **Live Chat (`visitor / guest` & `admin / manager`)**:
  - `api.getVisitorChatConversation(visitorId: string): Promise<{ conversation: ChatConversation | null; messages: ChatMessage[]; withinWorkingHours: boolean }>`
  - `api.startOrUpdateVisitorChat({ visitorId, name, contact, locale? })`
  - `api.sendVisitorChatMessage({ visitorId, name?, contact?, text, locale? })` — Enforces plain-text 2000 char limit, 10 msgs/min rate limit (`429 RATE_LIMITED`), working-hours auto-reply, and cross-tab `BroadcastChannel` sync.
  - `api.markVisitorChatRead(visitorId: string): Promise<void>`
  - `api.adminGetChatConversations(params?: AdminChatsParams): Promise<ChatConversation[]>`
  - `api.adminGetChatMessages(conversationId: string): Promise<{ conversation: ChatConversation; messages: ChatMessage[] }>`
  - `api.adminReplyChatMessage(conversationId: string, text: string)` — Writes audit log, creates visitor in-app notification, syncs via `BroadcastChannel`.
  - `api.adminUpdateChatConversation(conversationId: string, patch: { status?; assignedManagerId?; internalNotes? })` — Writes audit log.
  - `api.adminGetStaffUsers(): Promise<{ id: string; name: string; role: 'admin' | 'manager' }[]>`
- **Admin Outbox & Templates**:
  - `api.adminGetOutbox(params?: OutboxQueryParams): Promise<Paginated<OutboxMessage>>` (`admin`, `manager`)
  - `api.adminExportOutbox(params?: OutboxQueryParams): Promise<OutboxMessage[]>` (`admin`, `manager`, unpaginated for full CSV export)
  - `api.adminResendOutboxMessage(id: string): Promise<OutboxMessage>` (`admin`, `manager`, writes audit log)
  - `api.adminGetNotificationTemplates(): Promise<NotificationTemplate[]>` (`admin`, `manager`)
  - `api.adminUpdateNotificationTemplate(key, payload): Promise<NotificationTemplate>` (`admin` only; `manager` -> `403 FORBIDDEN`; writes audit log)
- **Automatic Restock & Event Triggers**:
  - Order lifecycle (`order_new`, `order_confirmed`, `order_packed`, `order_shipped`, `order_delivered`, `order_cancelled`, `order_returned`), payment lifecycle (`payment_received`, `payment_refunded`), callbacks (`callback_received`), password reset (`password_reset`), and restock (`back_in_stock`) automatically enqueue email/SMS outbox items respecting per-customer preferences and simulate `queued -> sent` delivery.
  - Restocking a product from `<= 0` to `> 0` (`adminUpdateProduct`, `adminAdjustStock`, `adminBulkUpdateProducts`, `adminImportProductsCsv`, `adminCancelOrder`, `cancelMyOrder`, `adminUpdateOrderStatus`, `adminBulkUpdateOrderStatus`) automatically sends `back_in_stock` outbox + `InAppNotification` records and marks subscriptions fulfilled (`notified = true`, `fulfilledAt`).

---

## 4. Realtime Sync, Idempotency & Security Hardening

- **Single Commit-After-Publish Boundary**: Every mutating method in `src/services/apiClient.ts` awaits persistence first and publishes typed events (`src/services/realtime/types.ts`) through `RealtimeClient` once after commit (`product.changed`, `price.changed`, `stock.changed`, `discount.changed`, `coupon.changed`, `category.changed`, `brand.changed`, `settings.changed`, `order.created`, `order.status`, `payment.status`, `review.changed`, `user.changed`, `notification.new`, `chat.message`, `chat.typing`, `chat.read`, `presence.update`).
- **Central Query Invalidation**: `src/services/realtime/RealtimeClient.ts` maps incoming events exclusively via `applyDomainInvalidation()` in `src/lib/queryKeys.ts`, suppresses own-tab echoes, collapses bursts (`> 20` events per `200ms`), and never re-publishes on invalidation.
- **Order Idempotency & Atomic Variant Stock**:
  - `CreateOrderPayload` supports an optional `idempotencyKey`. Concurrent or retried `api.createOrder()` calls with the same non-empty key return the persisted order without duplicating stock deductions or order IDs.
  - Order creation and cancellation atomically decrement/restore matching `product.variants[i].stock` when `variantId` is supplied, in addition to top-level `product.stock`, recording `StockMovement` audit rows.
- **Wishlist Authorization Guard**:
  - `getWishlist(ownerKey)` and `toggleWishlist(ownerKey, productId)` enforce authenticated session ownership whenever `ownerKey` begins with `user:` (allowing only `user:<currentUserId>` or `admin`).
  - `mergeWishlist(guestKey, userId)` requires an active session matching `userId` (or `admin`).
- **Session Expiry & Revocation**:
  - `requireSession()` clears invalid/expired/blocked tokens and invokes `emitSessionExpired()`.
  - `PublicLayout` and `AdminLayout` automatically clear client auth state and preserve the intended `location.pathname + search` across redirect to `/login` or `/admin/login`.
  - Non-staff accounts authenticating on `/admin/login` have their token revoked immediately via `api.logout()`.
- **Reference**: See `docs/REALTIME.md` for full transport specs, topic RBAC matrix, `server/dev-relay.mjs`, and production WebSocket integration steps.

