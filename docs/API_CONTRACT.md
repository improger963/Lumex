# LUMEX API Contract & Functional Specification v2

All frontend hooks and components consume a single API boundary (`api` exported from `src/services/apiClient.ts`), backed by IndexedDB (`src/services/db.ts` schema v8, `src/services/seed.ts` seed v12, `src/services/contentSeed.ts` content seed v1) via `src/services/mockApi.ts`, `src/services/mockApiExtensions.ts`, `src/services/mockApiCommunication.ts`, `src/services/mockApiContent.ts`, and `src/services/productOperations.ts` in **demo** mode. Each domain sits behind a transport selector, so with `VITE_API_TRANSPORT=http` the same boundary is served by the real Laravel backend — identity (V2), catalog (V3, `CATALOG_ARCHITECTURE.md`), inventory/warehouses/suppliers/procurement (V4, `backend/INVENTORY_ARCHITECTURE.md` + `backend/PROCUREMENT_ARCHITECTURE.md`) and pricing/promotions/coupons/tax (V5, exposed as the `api.pricingApi` transport — `backend/PRICING_ARCHITECTURE.md` + `backend/PROMOTION_ARCHITECTURE.md`). The commerce domain (V6 cart/checkout/orders, `api.commerceApi`), the money and returns domain (V7 payments, refunds, RMAs, delivery, `api.commerceV7Api` — §6 below) and the finance/CRM domain (V8.3, `api.financeV83Api` + `api.crmApi`) use the same selector pattern. Backend requests never silently fall back to mock data on failure, and the browser never computes authoritative stock, cost or price. The remainder of this document describes the **contract shapes** both transports honour.

---

## 1. IndexedDB Schema & Non-Destructive Seeding

- **Database**: `lumex_db` (`DB_VERSION = 8`, `SEED_VERSION = 12`, `CONTENT_SEED_VERSION = 1`)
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
- `api.getProducts(params?: GetProductsParams): Promise<Paginated<PublicProduct>>` — Strips private wholesale fields (`cost`, `markupPercent`, `marginPercent`, `profit`) and applies active `PromoRule` & `ProductDiscount` pricing. Optional delivery-aware params stay supported for API compatibility: `deliverySpeed` (`today | tomorrow | upto3 | upto7 | any`), `deliveryRegion`, `pickupToday`, `freeShipping`, `onOrder`, plus `sort: 'delivery_asc'`. The storefront no longer sends the delivery filters (delivery is not a catalog facet); `delivery_asc` still ranks by `estimateDelivery()`.
- `api.getProduct(slug: string, options?: { allowInactivePreview?: boolean }): Promise<PublicProduct>` — Throws `404 NOT_FOUND` for inactive/missing products unless `allowInactivePreview` is set AND caller holds an active `admin`/`manager` session.
- `api.getSitemapEntries(): Promise<SitemapEntry[]>` — Live sitemap source list of public static pages, categories, brands, and active products.
- `api.getProductsByIds(ids: string[]): Promise<PublicProduct[]>`
- `api.getCategories(): Promise<Category[]>`
- `api.getBrands(): Promise<Brand[]>`
- `api.getRelatedProducts(productId: string, limit?: number): Promise<PublicProduct[]>`
- `api.getSearchSuggestions(query: string): Promise<{ products: PublicProduct[]; categories: Category[]; brands: Brand[] }>` — Cross-script (`hy` <-> Latin, `ru` <-> Latin, QWERTY keyboard-layout swap) + Levenshtein fuzzy matching.
- `api.getPromoRules(): Promise<PromoRule[]>`
- `api.adminGetSettings(): Promise<StoreSettings>` — Returns public store settings for guests/customers (omits `defaultMarkupPercent`) and full settings for staff.
- `api.getCustomerPricingGroup(): Promise<{ group: 'wholesale' | 'vip' | undefined }>` — **Run C.** Returns the current session's wholesale tier derived from its linked `CustomerRecord.group`. Guests, staff sessions without a linked customer record, and `new`/`returning`/empty groups all receive `undefined`. Public settings (`getSettings` / `adminGetSettings`) expose the additive `wholesaleDiscountPercent` and `vipDiscountPercent` integers so client-side recomputation stays truthful.
- **Run C tier pricing boundary**: `getProducts`, `getProduct`, `getFeaturedProducts`, `getCategoryProducts`, `getDailyOffer` and `getCompareProducts` keep `PublicProduct.price` at the base promo/discount resolution and do **not** bake the wholesale multiplier in — the storefront re-runs `resolveProductPricing(product, now, [], tier)` (via `useWholesaleTier()`) so the tier is applied exactly once and never double-counted on already-resolved reads. The tier is applied authoritatively server-side only in money paths that start from the raw stored product: `createOrder`, `adminQuoteOrder`/`adminCreateOrder` (manual, derived from `customerId`, never the acting staff identity) and `validateCartLines`' `currentPrice`.
- **Run D pricing-depth boundary**: `PublicProduct` additionally carries the optional per-SKU absolute overrides `wholesalePrice` and `vipPrice` (integer AMD unit prices, not stripped by `toPublicProduct`), and public settings carry the global `volumeTiers: VolumeTier[]` ladder plus `wholesaleMinOrderValue` (integer AMD, `0`/undefined disables). Per line, for a `wholesale`/`vip`-tagged shopper only, resolution precedence is **override → max(group percent, matching volume-tier percent) → group percent**; guests and `new`/`returning` keep base pricing. Volume steps need `minQty ≥ 2`, so single-unit displays never fire a volume discount but overrides still do; cart/checkout/money paths thread the aggregate line `qty`. `createOrder` now rejects a wholesale/VIP order whose subtotal is under `wholesaleMinOrderValue` with `400 WHOLESALE_MIN_ORDER` (`{ min, subtotal }`); manual staff orders surface the shortfall but are **not** blocked. The frozen `OrderFinanceSnapshot` gains a `wholesalePricingMode` hint (`percent | volume | override | mixed`) alongside the existing per-line prices.

### B. Cart Validation, Coupons, Checkout & Orders
- `api.validateCartLines(lines: Array<{ productId: string; variantId?: string; qty: number; expectedPrice?: number }>): Promise<CartValidationResult>`
- `api.validateCoupon(code: string, subtotal: number): Promise<CouponValidationResult>` — Validates active status, `startsAt`, expiry, `minSubtotal`, `usageLimit`, and `perUserLimit`.
- `api.createOrder(payload: CreateOrderPayload): Promise<Order>` — Atomic IndexedDB read-write transaction: verifies product/variant stock, computes authoritative prices (product discounts + promo rules + coupon + shipping + VAT), decrements stock, increments coupon usage, appends `StockMovement` (`reason: 'order'`), and initializes `statusHistory`. Freezes the delivery promise at placement (`promisedMinDate`, `promisedMaxDate`, `promisedMode`, `promisedMethod`) using the cart-wide slowest line; the human label is derived at render time (`formatPromisedLabel`), and later shipping/settings changes never rewrite a past order.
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
- **Products & Bulk Ops**: `adminGetProducts`, `adminGetProduct`, `adminCreateProduct`, `adminUpdateProduct` (supports `expectedVersion`), `adminDeleteProduct`, `adminRestoreProducts`, `adminToggleProduct`, `adminDuplicateProduct`, `adminBulkToggleProducts`, `adminBulkUpdateMarkup`, `adminBulkUpdateProducts`, `adminBulkDeleteProducts`, `adminValidateProductsCsv`, `adminImportProductsCsv`, `adminGetOrderProductIds`. Product payloads (single, bulk and CSV) accept the delivery fields `availabilityType`, `leadTimeDays { min, max }`, `handlingDays` and `pickupReady`; CSV columns are `availabilityType, leadMin, leadMax, handlingDays, pickupReady`.
- **Categories & Brands**: `adminCreateCategory`, `adminUpdateCategory` (`expectedVersion`), `adminDeleteCategory`, `adminReorderCategories` (audited), `adminCreateBrand`, `adminUpdateBrand` (`expectedVersion`), `adminDeleteBrand`
- **Orders & Payments**: `adminGetOrders`, `adminGetOrder`, `adminUpdateOrderStatus` (`expectedVersion`), `adminUpdateOrderNote` (`expectedVersion`, audited), `adminCancelOrder`, `adminBulkUpdateOrderStatus`, `adminUpdateOrderPaymentStatus` (`expectedVersion`)
- **Delivery Promise**: `adminGetOrders({ lateOnly })` returns open orders whose `promisedMaxDate` has passed and `adminGetOrders({ atRiskOnly })` returns open orders due within 2 days. `adminAdjustOrderPromise(id, { minDate, maxDate, reason }, { expectedVersion })` — `admin` **or** `manager`; validates `YYYY-MM-DD` keys and `minDate <= maxDate`, requires a reason (≥ 3 chars), rewrites `promisedMinDate`/`promisedMaxDate` plus `promisedAdjustedAt`/`promisedAdjustmentReason`, appends a `statusHistory` entry with `kind: 'delivery'`, writes an `adjust_order_promise` audit row, and enqueues the `order_delivery_updated` notification (email + SMS respecting preferences).
- **Inventory & Pricing**: `adminAdjustStock`, `adminGetStockMovements`, `adminUpdateLowStockThreshold`, `adminGetDiscounts`, `adminBulkToggleDiscount`, `adminBulkDeleteDiscount`, `adminCreatePromoRule`, `adminUpdatePromoRule` (`expectedVersion`), `adminDeletePromoRule`, `adminGetCoupons`, `adminGetCouponUsage`, `adminCreateCoupon`, `adminUpdateCoupon` (`expectedVersion`), `adminDeleteCoupon`
- **Commercial Engine (V5, `api.pricingApi`)**: authoritative reads `getPriceCard`, `getDailyOffer`, `createQuote`, `getQuote`, `validateCoupon`, `reserveCoupon`; admin surfaces for price lists/items/tiers, promotions + `transition`, daily offers, coupons + reservations/`release`, customer pricing assign/revoke, tax configurations, price history, base-price writes, `previewPricing`, bulk preview/confirm, and price import/export. In backend mode every price originates from the server `PricingEngine` (`pricing.ts`/`pricingTransport.ts`, **no mock fallback**); in demo mode these return `null`/reject so `lib/pricing.ts` stays the isolated demo path. Full contract: `backend/PRICING_ARCHITECTURE.md` §14–§15.
- **Moderation**: `adminGetReviews`, `adminModerateReview`, `adminGetBackInStock`, `adminMarkBackInStockNotified`, `adminGetCallbacks`, `adminHandleCallback`, `adminGetNewsletterSubscribers`
- **Analytics & Search**: `adminGetStats(period?: 'today' | 7 | 30 | 90 | { from, to })` — Returns KPIs, `conversionProxy`, `topProducts`, `topCategories`, `ordersAtRisk` (open orders past their promised `maxDate`), `unreadChats`, `queuedOutbox`, `failedOutbox`, `recentAuditLogs`, and `lowStockProducts`. `adminGlobalSearch(query)` searches products/orders (and users for `admin` only).
- **Admin-Only Governance**: `adminGetUsers`, `adminGetUserOrderCounts`, `adminGetUserOrderStats`, `adminUpdateUserRole`, `adminToggleUserBlock`, `adminUpdateUserNote`, `adminDeleteUser`, `adminUpdateSettings` (`expectedVersion`), `adminUpdateNotificationTemplate` (`expectedVersion`), `adminGetAuditLogs`, `adminExportDatabase`, `adminImportDatabase`.

### E1. V7 Run A additions — source implemented, runtime acceptance pending

Existing endpoints remain available; the product list uses the additive preview/commit operation below for quick edits and bulk changes.

- **Product fields**: optional `barcode?: string` and `archivedAt?: string` (ISO timestamp). No IndexedDB version/index change: existing records remain valid. Archives preserve inventory and history but are unpublished; restoration removes `archivedAt` and leaves `active: false` until explicitly published.
- **Catalog queries**: `adminGetProducts({ archived, health, q, ... })` accepts `archived: true` (archives only), `false` (exclude archives), or omitted (both), and `health: 'missingPhotos' | 'missingPrices' | 'profitWarnings'`. The product-list UI defaults to excluding archives. `q` additionally matches barcode, preserving name/SKU/internal-code search. Missing-photo checks recognize the existing placeholder resolver; missing-price checks use nonfinite/nonpositive stored prices. Profit-warning queries require cost access and use existing finance rules. Public active-only listing excludes archived records.
- **SKU suggestion**: `adminSuggestProductSku(): Promise<string>` requires staff authorization and returns an unused `LX-…` suggestion. It does not reserve the SKU. Creation performs case-insensitive SKU and slug collision checks inside its existing write transaction; save collisions return `SKU_TAKEN` / `SLUG_TAKEN` for correction.
- **Preview/commit**: `adminRunProductOperation(request: ProductOperationRequest, preview = true): Promise<ProductOperationResult[]>`, authorized for `admin`/`manager`. The request contains `{ operationId, ids, operation, expectedVersions? }`. IDs are deduplicated; at most 1,000 supplied IDs. `operationId` must match `/^[a-zA-Z0-9_-]{8,100}$/`.
- **Operations**: `{ kind: 'update', patch: ProductBulkPatch }`, `{ kind: 'duplicate' }`, or `{ kind: 'delete' }`. Patches support category, brand, publication, archive, discount, price, stock, markup and delivery overrides. Markup requires cost access. Price sets an absolute AMD amount rounded to 10 and clears the direct product discount/original price; category/brand promotions still apply. Stock sets an absolute nonnegative safe integer, not a delta; it does not redistribute variant stock. Handling overrides are integers 0–60 days; lead ranges are ordered integers 0–365 days.
- **Readonly preview**: uses the same transformation as commit, returning role-projected `{ id, before?, after?, errorCode? }`. It does not mutate products, audit, stock, receipts or notifications. Use each preview `before.version` (legacy fallback 1) in `expectedVersions[id]` for confirmation. Preview does not reserve duplicate internal codes against other writers.
- **Versioned commit**: pass `preview = false`. Each unreceipted row requires its expected version, checked under the write lock. Expected validation/conflict failures are returned per row; other valid rows may commit. Unexpected storage failures abort the transaction and reject the call. Product changes, stock movements, audit entries and receipts commit together across the existing stores.
- **Receipts and retry**: successful rows store `product-operation:<actorId>:<operationId>:<productId>` in `meta`. Retrying the same actor, operation ID, product ID and serialized operation returns the stored result with `replayed: true`, without reapplying stock or duplication. Reusing that identity with a different operation returns `OPERATION_REUSED`. After a mixed result, re-preview/reconfirm only failed rows. After an ambiguous transport failure, resend the unchanged confirmed request. The current UI retains request IDs in component memory only; reload/unmount recovery is not implemented. This contract does not add idempotency to legacy creation/CSV endpoints.
- **Duplication**: generates distinct product/internal/SKU/slug and variant identities, sets product and variant stock to zero, and leaves the copy unpublished. Barcode, archive and rating/review aggregates are cleared. Historical order lines and finance snapshots are not copied or rewritten.
- **History/publication safety**: operation deletion and single-product deletion reject `PRODUCT_HAS_ORDERS` for any historical order reference. Use archive instead. Explicit publication checks the existing product-form requirements and rejects `PRODUCT_INCOMPLETE` for invalid or archived products. Draft saves in the UI retain existing required-field validation.
- **Results/privacy**: responses use the same role projection as other admin product APIs. Known row codes include `NOT_FOUND`, `VERSION_CONFLICT`, `OPERATION_REUSED`, `PRODUCT_HAS_ORDERS`, `PRODUCT_INCOMPLETE`, `INVALID_CATEGORY`, `INVALID_BRAND`, `INVALID_STOCK`, `INVALID_PRICE`, `INVALID_MARKUP`, `INVALID_DISCOUNT`, `INVALID_DELIVERY`, and `INVALID_OPERATION`. Request-level authorization/shape/storage errors reject. Single-product update/toggle conflict details now also project `latest` according to role rather than exposing raw cost.
- **Existing single writes**: product update and publication toggle recheck the initial version inside their write transactions and commit their audit entries atomically. Update also rechecks SKU/slug collisions under the lock. Existing cost-inference policy remains unchanged; this is not an audit of every legacy writer.
- **Deletion undo hardening**: single, bulk and operation deletion store an authoritative private snapshot in `meta` under `deleted-product:<id>` in the deletion transaction. `adminRestoreProducts(products)` retains its argument type but uses only each supplied ID/version, never client-supplied cost, price or stock. A matching stored deletion is required; managers may undo their own deletion and admins may undo any. Restore rejects stale deletion versions, existing product/identity collisions and missing receipts; the batch is atomic. Restored versions advance, and replay returns no changed rows, audit or event without overwriting later edits. Deletions made before this change have no receipt and cannot be safely undone through client snapshots. This undo restores the deleted record's original publication state and is distinct from archive restoration, which remains unpublished.
- **Events/invalidation**: the facade publishes one `product.changed` event for a commit containing successful non-replayed rows, never for readonly preview or replay-only results. It carries entity IDs, not private product snapshots. The existing `productChanged` domain additionally invalidates stock movements and finance. Cross-tab runtime verification is pending; browser-only storage is not cross-device synchronization.
- **Dashboard dates/meaning**: `adminGetStats` retains its existing signature and field names, including `revenue30d`, `orders30d`, and `users.newThisMonth`, but those values follow the requested period. Inclusion and chart buckets use the configured store calendar; comparison uses the preceding equal-length period. Sales/AOV exclude cancelled/returned orders but do not require paid status; catalog margin is not realized profit. Operational queue counts are current all-time counts independent of the report period. The UI defaults to today and provides yesterday, 7/30 days, current/previous month, and an inclusive custom range of at most 366 days. Managers receive no audit-log rows and receive role-redacted pending orders.

Verification evidence and remaining Run A work are recorded in `PROGRESS.md`; these contracts are not a claim that runtime tests passed.

### E2. V7 Run B additions — source implemented, runtime acceptance pending

Run B extends the `api` facade with retail operations. All mutations route through `runOperation` in `src/services/operationCore.ts`, which enforces a versioned actor-scoped receipt key, canonical payload fingerprint, and an atomic IndexedDB transaction that also writes audit rows. Replays of an identical `(actor, action, operationId)` return the persisted receipt without reapplying the mutation; a fingerprint mismatch rejects with `OPERATION_REUSED`.

- **Retail actions (`retailActionSchema`)**: `supplier_save`, `purchase_save`, `purchase_status`, `purchase_receive`, `purchase_cost`, `inventory_change`, `manual_order`, `return_create`, `return_approve`, `return_reject`, `return_receive`, `return_refund`, `customer_save`, `customer_group`. `supplier_save`, `purchase_*`, `inventory_change` require `admin` or `manager`; `manual_order` is admin + manager; the rest are admin + manager by default. Managers cannot see cost snapshots on non-owned responses (role projection via `finance` fields).
- **Suppliers & purchases** (`src/services/mockApiPurchases.ts`): `adminListSuppliers`, `adminGetSupplier`, `adminSaveSupplier` (upsert with `expectedVersion`), `adminListPurchases`, `adminGetPurchase`, `adminSavePurchase` (draft editing only), `adminTransitionPurchase` (status machine: `draft → ordered → partially_received → received → cancelled`), `adminReceivePurchaseLine` (posts stock + inventory journal atomically and stamps weighted cost), `adminDeleteSupplier` (rejects with `SUPPLIER_HAS_PURCHASES`). Purchase documents never overwrite existing product cost; they update weighted cost on receipt only.
- **Manual orders** (`src/services/mockApiOrders.ts`): `adminCreateManualOrder` — same validation path as `createOrder`, stamps `source: 'manual'`, `createdByStaffId`, optional `internalNote`, and honours per-variant stock atomicity plus `finance` snapshot. Staff customer association must be explicit and validated; `customerId` links a `CustomerRecord` and cannot be fabricated. `RETURN_REVIEW_REQUIRED` gate: `adminUpdateOrderStatus` rejects a direct transition to `returned` unless an approved return record exists for the order.
- **Returns & refunds** (`src/services/mockApiReturns.ts`): `adminListReturns(params?: { status?, orderId? })`, `adminGetReturn(id)`, `adminCreateReturn` (line-level `quantity ≤ order.qty − alreadyClaimed`, `RETURN_EXCEEDS_AVAILABLE` otherwise), `adminApproveReturn`, `adminRejectReturn` (requires ≥ 3 char reason), `adminReceiveReturn` (restocks selected lines and writes inventory journal), `adminRecordRefund` (only after `received`; validates amount ≤ paid total minus prior `refund_recorded` adjustments; produces a `financialAdjustments` record and updates `order.finance` snapshot; `RETURN_REFUND_ALREADY`, `RETURN_REFUND_UNPAID`, `RETURN_REFUND_NOT_REQUIRED`, `RETURN_REFUND_EXCEEDS` are the specific error codes). Status flow: `requested → approved | rejected`, `approved → received`; refund is orthogonal and only allowed from `received`.
- **Customers** (`src/services/mockApiCustomers.ts`): `adminListCustomers({ q?, group? })` merges three sources — `crm` (real `CustomerRecord`), `account` (registered users not yet in CRM, id `acc:<userId>`), `guest` (grouped by normalised phone digits from guest orders without `userId`/`customerId`, id `guest:<digits>`); a phone already covered by a CRM record is deduped. `adminGetCustomer(id)` returns a `CustomerProfile` with orders matched via `customerId` / `userId` / exact phone digits only (never by name), aggregated `netCompletedTotal` (delivered totals minus `refund_recorded` adjustments), `aov` (net / completed purchase count with explicit denominator), saved addresses (by `userId`), linked returns (by linked order IDs) and chat conversations (strictly by `userId`). `adminSaveCustomer` and `adminAssignCustomerGroup` accept `expectedVersion` and reject with `CUSTOMER_ALREADY_LINKED` when a different CRM record already references the same `userId`.
- **Events / invalidation**: On successful commit the facade publishes `supplier.changed`, `purchase.changed`, `inventory.changed`, `return.changed`, `customer.changed` (see `REALTIME.md §2`) plus `stock.changed` / `order.status` when the underlying mutation touches those domains. Each event invalidates the corresponding domain via `applyDomainInvalidation` (`returnChanged`, `customerChanged`, `stockChanged` etc.). Cross-tab delivery has not been verified in this session; browser-only storage is not cross-device synchronisation.
- **Database**: IDB version 9 adds `customers`, `financialAdjustments`, `returns` stores with `by-user` (unique on `userId`), `by-phone`, `by-order`, `by-status` indexes as applicable. Migration is additive only; existing records remain valid and backups from v8 import without change. `retailBackup.ts` validates cross-references between orders ↔ customer/customerId, returns ↔ orders, and adjustments ↔ orders. No destructive migrations were executed.
- **UI / navigation**: `/admin/orders/new`, `/admin/orders/:id` (with inline returns section and customer profile link), `/admin/returns`, `/admin/returns/:id`, `/admin/customers`, `/admin/customers/new`, `/admin/customers/:id`, `/admin/suppliers(/:id)`, `/admin/purchases(/:id)`, `/admin/inventory`. Sidebar groups expose `customers`, `returns`, `suppliers`, `purchases` under their existing capabilities; admin-only user/security pages are separate.

These contracts describe the current source shape only. Vitest and Playwright suites were not re-executed in this session; see `PROGRESS.md` for verification status.

### E3. V7 Run C additions — wholesale tier pricing (source implemented, runtime acceptance pending)

Run C adds percentage-based wholesale / B2B pricing keyed on `CustomerGroup = 'wholesale' | 'vip'`. The tier lives on `StoreSettings` (two integers, `wholesaleDiscountPercent` / `vipDiscountPercent`, `0`/undefined disables it), never on the customer or the product. Only group-tagged, logged-in shoppers see adjusted pricing; guests and `new`/`returning` customers always see base catalog pricing.

- **Pricing engine** (`src/lib/pricing.ts`): `resolveProductPricing(product, nowMs, promoRules, tier?: WholesaleTierInput)` gained an optional fourth parameter. When `tier.group` matches a percent that is an integer in `[1, 100]`, the multiplier is applied **after** product discount and best category/brand promo rule and **before** any variant `priceDelta`, with the result re-rounded to the nearest 10. The return shape gains an optional `wholesaleApplied: { group, percent, baseBeforeTier }` for UI labelling. The function stays pure — callers without customer context (admin projections, CSV, analytics) omit `tier` and get unchanged behaviour.
- **Resolution helpers** (`src/services/mockApiCustomers.ts`): `getPricingGroupForUser(userId)`, `getWholesaleTierForUser(userId, settings)` and the session-scoped `getCustomerPricingGroup()`; a `CustomerRecord` read by the unique `by-user` index decides the group — no name/phone matching. Fronted by the `useCustomerPricingGroup()` / `useWholesaleTier()` hooks and `queryKeys.customerPricingGroup(userId)`.
- **Order snapshot**: `OrderFinanceSnapshot` records the frozen `wholesaleGroup` and `wholesaleDiscountPercent` at commit (`computeOrderFinanceSnapshot({ ..., wholesale })`). Historical orders are never rewritten by later settings edits; refunds/returns continue to derive from the frozen line prices and finance snapshot.
- **Invalidation**: `customerChanged` and `settingsChanged` domains now invalidate `queryKeys.customerPricingGroup()` (and `settingsChanged` invalidates `storeSettings`), so a group edit or a percentage change refreshes the shopper's storefront pricing on their next fetch (same tab/app instance only; no cross-device claim). No new realtime event type — `settings.changed` gained `wholesaleDiscountPercent` / `vipDiscountPercent` in `changedFields`.
- **Data model**: additive only — no new store, no new index, no migration; `db.ts` remains at v9. Existing records stay valid with the fields undefined.

These contracts describe the current source shape only. Vitest, Playwright and browser suites were not executed in this session (shared-setup blocker from Run A/B); verification was limited to `tsc --noEmit`, `tsc --noEmit --noUnusedLocals`, `node scripts/check-guards.mjs` and a direct hy/ru key-set parity comparison. See `PROGRESS.md`.

### E4. V7 Run D additions — wholesale pricing depth (source implemented, runtime acceptance pending)

Run D deepens the Run C percentage tier with three additive, pricing-only capabilities: per-SKU absolute wholesale/VIP price overrides, a global quantity-based volume-tier ladder on `StoreSettings`, and a wholesale minimum-order-value rule. It adds no request/approval workflow, no wholesale-only visibility gating, no segment analytics, and no per-SKU or per-category ladders (deferred). Scope stays wholesale/VIP-tagged customers; every other audience keeps base catalog pricing.

- **Data model** (`src/services/types.ts`): `Product` gains optional `wholesalePrice` / `vipPrice` (integer AMD unit-price overrides). New exported `VolumeTier = { minQty: number; percent: number }`. `StoreSettings` gains `volumeTiers?: VolumeTier[]` (ascending `minQty`) and `wholesaleMinOrderValue?: number`. `OrderFinanceSnapshot` gains `wholesalePricingMode?: 'percent' | 'volume' | 'override' | 'mixed'`. Additive only — `db.ts` stays at v9, no new store/index, no migration, seed untouched; existing records remain valid with the fields undefined.
- **Pricing engine** (`src/lib/pricing.ts`): `WholesaleTierInput` gained `volumeTiers?` and `qty?`; `WholesaleApplied` gained `mode?` and `minQty?`. Inside the qualified branch the precedence is (1) an integer `override` in `(0, finalPrice)` wins and derives its effective percent, else (2) the highest volume step with `minQty ≤ qty` and integer `percent ∈ [1,100]` combined as `effectivePercent = max(groupPercent, tier.percent)` (`mode` becomes `volume` only when the step beats the group percent), else (3) the Run C group percent (`mode: 'percent'`). The existing `tiered > 0 && tiered < finalPrice` guard and nearest-10 rounding are preserved; the function stays pure and unit displays that omit `qty` resolve at `qty = 1`.
- **Resolution threading**: `useWholesaleTier()` (`src/hooks/useCustomerPricingGroup.ts`), `getWholesaleTierForUser()` (`src/services/mockApiCustomers.ts`) and `buildCustomerTier()` (`src/services/mockApiOrders.ts`) now carry `settings.volumeTiers` into the tier input. Cart, checkout, `createOrder`, `computeQuote` and `validateCartLines` thread the aggregate line `qty` so `currentPrice` and quotes match the volume ladder; unit displays (ProductCard/ComparePage/DailyOfferCard/ProductPage price) still omit `qty`.
- **Money paths**: `createOrder` builds the tier with `volumeTiers`, threads `qty` per line, and after the subtotal gate throws `400 WHOLESALE_MIN_ORDER` (`{ min, subtotal }`) for a wholesale/VIP order under `wholesaleMinOrderValue`; it derives `wholesalePricingMode` from the per-line modes (`single | mixed`) and writes it into the snapshot via `computeOrderFinanceSnapshot({ ..., wholesale: { group, percent, mode } })`. `computeQuote`/`adminCreateOrder` (manual) record the same mode hint but are **not** min-order-blocked (staff discretion). Refunds and margin history keep deriving from the frozen per-line prices; `wholesalePricingMode` is a hint and is never recomputed.
- **Admin surfaces**: `SettingsPage` pricing section gained a `wholesaleMinOrderValue` integer field and a `useFieldArray`-driven volume-tier repeater (rows of `minQty` + `percent`, add/remove, up to 5). `ProductFormPage` gained optional `wholesalePrice` / `vipPrice` integer inputs in the cost-gated pricing area (empty submits `undefined`, clearing the override). `validation.ts` extended `productFormSchema` and `settingsFormSchema` accordingly. `OrderDetailPage` renders the existing tier line with a mode chip for volume/override/mixed.
- **Realtime**: no new event, capability or route. `settings.changed` `changedFields` gained `volumeTiers` and `wholesaleMinOrderValue`; both reuse the `settingsChanged` domain, which already invalidates `storeSettings` and `customerPricingGroup` (and the product/customer domains already cover overrides and group tags).
- **Disclosure posture**: unchanged from Run C — tier percentages are already public in settings, so the raw override numbers flowing through `PublicProduct` expose no more than what a tagged shopper could already derive; no eligibility-gating of payload fields was added.

These contracts describe the current source shape only. Vitest, Playwright and browser suites were not executed in this session (shared-setup blocker from Run A/B); verification was limited to `tsc --noEmit`, `tsc --noEmit --noUnusedLocals`, `node scripts/check-guards.mjs` and a direct hy/ru key-set parity comparison. Nothing is seeded with an override or a ladder by default. See `PROGRESS.md`.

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
  - Order lifecycle (`order_new`, `order_confirmed`, `order_packed`, `order_shipped`, `order_delivered`, `order_delivery_updated`, `order_cancelled`, `order_returned`), payment lifecycle (`payment_received`, `payment_refunded`), callbacks (`callback_received`), password reset (`password_reset`), and restock (`back_in_stock`) automatically enqueue email/SMS outbox items respecting per-customer preferences and simulate `queued -> sent` delivery.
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
- **Delivery Invalidation (`deliveryChanged`)**: `product.changed` carrying any of `availabilityType`, `leadTimeDays`, `handlingDays`, `pickupReady`, `stock` and `settings.changed` carrying `delivery` both invalidate the `deliveryChanged` domain — catalog chips, filter counts, product page, cart and an open checkout refresh without a reload. `order.status` with `changedFields: ['promisedDate']` refreshes order/tracking views for the customer topic as well.
- **Reference**: See `docs/REALTIME.md` for full transport specs, topic RBAC matrix, `client/devtools/dev-relay.mjs`, and production WebSocket integration steps.

---

## 5. Delivery Estimation

Every "arrives in N days" surface (catalog chip, filter, product page, cart, checkout, order promise, invoice, JSON-LD) is produced by **one** pure module: `src/lib/delivery.ts`. Full rules and worked examples live in `docs/DELIVERY.md`; the contract-relevant points are:

- `estimateDelivery(product, quantity, method, region, now?, settings?)` → `DeliveryEstimate` (`minDate`, `maxDate`, `minDays`, `maxDays`, `mode`, `methodId`, `available`, `cutoffPassed`, `labelKey`, `labelParams`). `now` is injectable so callers and tests are deterministic.
- `estimateCartDelivery(lines, method, region, now?, settings?)` → the **slowest** line, never an earlier promise than any single item; returns `null` for an empty cart.
- `estimateForRegion(product, quantity, region, …)` resolves Yerevan vs regions from the region label and is the helper used by filtering and sorting.
- Method resolution accepts a `ShippingMethodConfig` or a method id; ids are resolved against `settings.shippingMethods` first, so admin-configured `transitDays`, `regionTransitDays`, `pickupReadyDays` and `cutoffTime` always win over the built-in defaults.
- `formatDeliveryLabel` / `formatDeliveryRangeLabel` / `formatPromisedLabel` render localized copy through the i18n `delivery.label.*` keys (hy + ru, with plural forms and store-timezone date formatting).
- `deliveryBucket` / `matchesDeliverySpeed` implement the catalog filter buckets (`today`, `tomorrow`, `upto3`, `upto7`), which are inclusive: a faster promise also satisfies a slower bucket.

---

## 6. Backend V7 Server Surface — Payments, Delivery, Returns & Refunds (2026-12-17)

Server-side contract for the V7 commerce engines. Money is **integer minor
units end-to-end**; all amounts derive from immutable order snapshots; the
append-only `payment_transactions` ledger is the sole proof of money movement.

### A. Customer self-service (`/api/v1/account`)

| Endpoint | Purpose |
| --- | --- |
| `POST orders/{order}/payments` | Initiate a payment intent for an eligible order |
| `GET orders/{order}/payments` | Intents, attempts and ledger entries for the order |
| `POST orders/{order}/payments/evidence` | Upload bank-transfer evidence (per attempt) |
| `GET orders/{order}/return-eligibility` | Return window + refundable amount (obligation, not a promise) |
| `POST orders/{order}/returns` | Create an RMA request (`returnType`, `reasonCode`, `items[]`, `resolutionRequested`) |
| `GET returns` / `GET returns/{return}` | Own RMA history / one owned RMA |
| `POST returns/{return}/cancel` | Cancel before receipt (owner-only) |

### B. Checkout (public)

| Endpoint | Purpose |
| --- | --- |
| `POST checkout/{session}/delivery-quote` | Authoritative delivery quotation; fee is computed server-side, never client-submitted |
| `POST payments/{provider}` | Provider webhook ingress — signature-verified, replay-safe, sanitized |

### C. Admin — payments (`can.permission:payments`)

`GET payments/methods` · `GET payments/intents` · `GET payments/intents/{id}` ·
`POST payments/intents` (open/reuse an intent for an order — `{orderId, methodCode?}`,
`methodCode` defaults to the order's `payment_method`; added V10 so staff can record
cash/bank on a guest order without a customer-initiated intent) ·
`POST payments/intents/{id}/reconcile` · `POST payments/intents/{id}/attempts` ·
`GET payments/transactions` · `GET payments/evidence/{id}` ·
`POST payments/attempts/{id}/confirm-cash` · `POST payments/attempts/{id}/confirm-bank` ·
`POST payments/attempts/{id}/fail`. Cash/bank confirmation is staff-only and the
amount must match the attempt exactly.

### D. Admin — refunds (money gate `returns.refund`, admin-only)

Reads (`GET refunds`, `GET refunds/{id}`) accept `payments` OR `returns.refund`
(resolved in policy); every money verb is pinned to `returns.refund`:
`POST refunds` (create obligation: `orderId`, `source`, `amountMinor`,
optional `returnRequestId`) · `POST refunds/{id}/approve` ·
`POST refunds/{id}/execute` (`executionMethod`: `provider` | `manual_cash` |
`manual_bank`) · `POST refunds/{id}/cancel`. A refund is an obligation —
approval never moves money; only the executed ledger entry proves settlement,
and cumulative refunds never exceed eligible collected funds.

### E. Admin — returns / RMAs (`can.permission:returns`)

`GET returns` · `GET returns/{rma}` · lifecycle verbs, one endpoint per step:
`POST returns/{rma}/authorize` (`approved`, `approvedQuantities` keyed by
**order item id**) · `POST returns/{rma}/receipt` (`quantities`, also keyed by
order item id) · `POST returns/{rma}/inspection` (`items[]` keyed by
**return item id**: `returnItemId`, `condition`, `result`, optional `notes`;
plus a free-text `overallNotes`) · `POST returns/{rma}/dispositions` (rows
keyed by return item id) · `POST returns/{rma}/restock` (`dispositionIds[]`,
optional `warehouseId`) · `POST returns/{rma}/complete` ·
`POST returns/{rma}/cancel`. States: `pending_review → awaiting_receipt →
received → under_inspection → completed` (+ `rejected` / `cancelled`).

Contract details the admin console depends on (V8.3.4):

- **Keying split.** Authorization and receipt answer "how many of what you
  bought", so they take `order_items.id`. Inspection and dispositions describe
  physical units already logged in, so they take `return_items.id`. Restock
  takes `return_dispositions.id` and is idempotent per row — `restocked_at`
  is projected on each disposition so the UI can hide rows that already moved.
- **`overallNotes` shape.** `return_inspections.overall_notes` is a JSON column
  while the request takes one string, so the boundary stores
  `{"summary": "<text>"}`. Sending an array back is the round-trip to expect.
- **Accepted states are the engine's, not the schema's.** `ReturnEngine` refuses
  verbs outside its own guards: `authorize` only in `pending_review`;
  `recordReceipt` in `awaiting_receipt|approved` (not `partially_approved`);
  `recordInspection` in `received`; `recordDispositions` in
  `under_inspection`; `complete` in `under_inspection|refund_pending`;
  `cancel` rejects `received|under_inspection|completed`;
  `POST …/restock` accepts `under_inspection|completed`. A refusal returns
  `422` with the engine's code (`invalid_state_for_cancellation`, …), so the
  console mirrors the guards (`rmaAffordances`) rather than offering a button
  that can only fail.
- **Unwritten states.** `approved`, `partially_approved` and `refund_pending`
  exist in the status list but no server code path writes them; the console
  labels them and does not offer them as filters.
- **No admin create endpoint.** Staff file an RMA through the account route
  (`POST /account/orders/{order}/returns`), which `OrderPolicy::view` grants to
  holders of `orders`. It defaults `contact_name`/`contact_email` to the acting
  user, so a staff filing must pass the customer's own contact details.
- **Identifier asymmetry.** Route parameters accept a surrogate id *or* an
  order number (`Order::resolveRouteBinding`), but the list filters
  `?orderId=` on returns, payments and refunds are cast to int — a display
  number such as `ORD-00042` matches nothing there. Clients must send the
  numeric id.

### F. Admin — delivery (`can.permission:delivery`, read-only oversight)

`GET delivery/methods` · `GET delivery/methods/{id}` (zones + rates) ·
`GET delivery/quotes`. Zone/rate configuration is deliberate data entry; nothing
is inferred or fabricated.

### G. Permissions introduced

`payments`, `delivery`, `returns` (V2 grant reused for RMAs), and
`returns.refund` — the admin-only money gate for refund execution. Customers
never receive any confirmation/execution capability; policies re-check
ownership per model.

### H. Admin console wiring (frontend V8.3.4)

These endpoints are consumed by three transport-gated screens:
`/admin/payments` (`PaymentsPage` — intents, attempts, transactions, cash/bank
confirmation, failure and reconciliation), `/admin/refunds` (`RefundsPage` —
obligation list and the approve → execute → cancel lifecycle) and
`/admin/returns` + `/admin/returns/{id}` (`RmaConsole` — the pipeline above, plus
a per-order panel on the order screen). They are backend-native: in demo
transport every read rejects with `requires VITE_API_TRANSPORT=http` and the
pages render a notice instead of a table, so no screen fabricates money or an
RMA. Conversely `adminUpdateOrderPaymentStatus` rejects with `501
NOT_IMPLEMENTED` in http transport — `payment_status` is derived from payment
operations, never written directly — and the order screen links to the two
consoles instead.

Verified by `CommerceContractTest` (12 feature tests through the real HTTP
stack): cash payment lifecycle, wrong-amount refusal, customer confirmation
refusal, refund obligation→approve→execute, over-refund refusal, manager
refund refusal, full RMA lifecycle, cross-customer isolation, eligibility
window, customer cancellation, delivery catalogue and admin-surface refusal.
The RMA lifecycle test additionally round-trips `overallNotes` through the
inspection write and asserts a fresh disposition carries a null `restockedAt`,
which is what the restock form filters on.

## 7. Backend V9 Server Surface — CMS, Media & Communication (2026-12-17)

Authoritative content, media-library and communication contract. One public
aggregate read serves the whole storefront; authoring, uploads and the support inbox
are capability-gated. Everything is additive — the IndexedDB demo path is unchanged,
and every backend-only V9 primitive rejects loudly in demo transport instead of
falling back to mock data.

### A. Public site content (no auth)

`GET /api/v1/site/content` → the single `PublicSiteContent` aggregate:
`siteInfo, navigation, home, banners, heroSlides, dailyOffer, announcement,
benefits, cta, faq, consent, seo, pages, mediaUrls, nextScheduleChangeAt`.

- Never auth-gated and identical for every visitor, so it is cached under one
  versioned key (`App\Support\SiteContentCache`). The version counter is bumped after
  any content or media write, **after** the transaction commits — caching a
  half-applied publication state is worse than not caching.
- Drafts, records outside their window, unpublished pages and private media are
  structurally absent from the projection, so a scheduled campaign cannot leak.
- `mediaUrls` maps **asset uuid → storage URL** and contains public assets only;
  the uuid is the reference a content record stores, never a raw URL.
- `nextScheduleChangeAt` is the earliest scheduled boundary — what the storefront
  revalidates against instead of polling.
- **Daily offers and promotional banners carry no money of their own.** V9 stores the
  schedule, the copy and the artwork; every price and discount badge is resolved by
  the V5 engines (`GET /pricing/daily-offer`, `GET /pricing/price` through
  `PricingEngine` / `PromotionEngine`). There is no second promotion system.

### B. Public support chat & notification bell (no auth)

| Endpoint | Purpose |
| --- | --- |
| `GET /chat/conversation` | the caller's own thread, or an empty one; opens the visitor binding |
| `POST /chat/conversation` | start a thread, or re-bind it for a signed-in customer |
| `POST /chat/messages` | visitor message — `throttle:chat` plus a per-visitor budget inside `ChatEngine` |
| `POST /chat/read` | mark the thread read |
| `GET /notifications` | bell rows addressed to the caller (user id, session email or visitor id); an unknown identity answers `[]`, never 401 |
| `POST /notifications/read-all` | `{ flipped }` — how many entries actually changed |
| `PATCH /notifications/{uuid}/read` | ownership is checked before the write |
| `GET` / `PUT /account/notification-preferences` | per-channel opt-out; contact details are never taken from the request body |

Ownership is deliberately not a route concern: `ChatEngine` resolves the thread from
the server-issued binding cookie (or the session for a signed-in customer) and refuses
a transcript that belongs to somebody else, so a guessed `visitorId` in the body can
neither read nor hijack a thread. `NotificationCenter` filters every bell query the same
way — a session always wins over an `email` param.

### C. Admin CMS (`ContentController`, capability per kind)

`GET /admin/content` · `GET /admin/content/completeness` ·
`GET /admin/content/preview` · `POST /admin/content/pages` ·
`DELETE /admin/content/pages/{slug}` · `GET|PUT /admin/content/{key}` ·
`GET /admin/content/{key}/versions` · `POST /admin/content/{key}/publish`,
`/unpublish`, `/schedule`, `/revert`.

- `{key}` matches `[A-Za-z0-9:_\-]+` because a page key is `page:{slug}`; the static
  segments are registered before it.
- Authorization is **per kind**, resolved inside `ContentEngine` from the loaded
  record. `ContentKind::capability()` mirrors `KIND_CAPABILITY` in
  `client/src/lib/contentRules.ts` (13 kinds → 12 grants): the client hides an editor
  it has no right to use, the server refuses the write anyway, and the two lists must
  stay identical.
- Writes are versioned: a stale `expectedVersion` → `409 VERSION_CONFLICT`; the
  previous data is pushed into `history` (capped at 20, newest first); `revert`
  re-commits a snapshot as a *new* version, so history is never destroyed and a revert
  is itself revertable.
- Every committed mutation appends an `audit_logs` row (`RecordContentAudit`,
  synchronous) carrying only the diff summary — the `before`/`after` payloads stay in
  `content_records.history`.
- `preview` is the staff-only aggregate that includes drafts and is never cached
  (it depends on who is asking); `completeness` reports
  `empty_field | missing_translation | expired_banner | missing_alt | broken_link`
  with `error` / `warning` severity.

### D. Admin media library (`can.permission:content.media`)

`GET /admin/media` · `POST /admin/media` (`throttle:sensitive`) ·
`POST /admin/media/{uuid}/replace` · `PATCH /admin/media/{uuid}` ·
`GET /admin/media/{uuid}/usage` · `GET /admin/media/{uuid}/download` ·
`DELETE /admin/media/{uuid}`.

- Uploads are real multipart posts (`file`, `filename`, `alt[hy]`, `alt[ru]`,
  `folder`, `visibility`). Bytes land on a Laravel disk and the stored path is
  generated, so a client filename can neither traverse nor collide.
- Optimization is non-destructive: the master upload is kept verbatim and a
  downscaled WebP derivative is written beside it (GD — no new dependency), so an
  operator can always recover the original.
- A `private` asset is stored on the `private` disk, is absent from the public
  aggregate, projects `url: null` and leaves the application only through
  `/download`, which the policy authorizes per asset.
- Delete is safe by construction: `409 MEDIA_IN_USE` while any content record still
  references the asset, and the row is removed before the bytes — a crash leaves dead
  bytes on disk, never a row pointing at nothing.
- `replace` keeps the uuid, so every record referencing the asset keeps rendering.

### E. Admin support inbox (`can.permission:chats`)

`GET /admin/chat/conversations` · `GET /admin/chat/staff` ·
`GET /admin/chat/conversations/{uuid}` ·
`POST /admin/chat/conversations/{uuid}/messages` ·
`PATCH /admin/chat/conversations/{uuid}`.

- Threads are addressed by **uuid**: a numeric id in an inbox URL would enumerate
  every other customer's conversation.
- `PATCH` carries `status`, `assignedTo`, `internalNote` and `orderId`. `orderId` is
  the server's **numeric** order id (`regex:/^\d{1,20}$/`, verified to exist, else
  `422 INVALID_ORDER`); `null` unlinks. The response projects `orderId` (stringified
  pk) plus `orderNumber`. Note the client's normalized `Order.id` is the *display*
  number, so the order picker reads the raw backend list (`rawAdminListOrders`)
  rather than the storefront projection.
- Reading a thread is access to a customer's personal data, not only a write, so
  `ChatEngine` trails the read itself.
- `staff` is capability-driven (who may be assigned), not role-name-driven.

### F. Outbox ledger & message templates

`GET /admin/outbox` · `GET /admin/outbox/export` ·
`POST /admin/outbox/{uuid}/resend` — all behind `can.permission:outbox`, which
managers hold. `GET /admin/notification-templates` uses the same gate (reading the
copy belongs to whoever reads the ledger); `PUT /admin/notification-templates/{key}`
is `settings`-only, because rewriting the copy every future customer receives is not
support work.

- A resend creates a **new** row carrying the copy the editor just fixed; the previous
  outcome is never edited. A resend of a row with no copy parks instead of queueing a
  blank.
- `export` is the whole filtered set, not a page.
- Templates are seeded idempotently (`NotificationTemplatesSeeder`, 13 keys) and a
  re-seed never rolls back an edit.

### G. Delivery is recorded, never simulated

`App\Jobs\DeliverOutboxMessage` sends each row through the channel's real transport and
stamps the outcome; `lumex:deliver-outbox` (scheduled every five minutes,
`withoutOverlapping`) is the resilience net for rows the job never reached and only
re-dispatches rows whose lease has elapsed.

- A row becomes `sent` **only because the transport accepted it**.
- A refusing transport retries on a doubling backoff (`lumex.communication.outbox.backoff_base_seconds`,
  default 30s) and after `max_attempts` (default 4) the row is parked `failed` carrying
  the provider's own words; a parked failure takes a human decision in the admin outbox,
  so the sweep never touches a `sent` or `failed` row.
- SMS enabled without a gateway **fails** instead of reporting a delivery.
- A template with no copy is recorded as a failure rather than sending an empty mail.
- Mail goes through the configured SMTP transport (`OutboxMail` +
  `resources/views/mail/outbox.blade.php`, Mailpit in dev); nothing is queued as
  delivered while no mail server is reachable.
- Channels are `email` and `sms` (`NotificationChannel`); the in-app bell row is the
  notification itself, not a channel, and an order-status change queues one row per
  enabled channel — internal bookkeeping statuses notify nobody.

### H. Permissions

Content grants: `content.siteInfo`, `content.navigation`, `content.homeBuilder`,
`content.banners`, `content.announcement`, `content.benefits`, `content.cta`,
`content.faq`, `content.pages`, `content.legal`, `content.seo`, `content.media`,
`content.merchandising` (hero slides **and** the daily offer). Communication grants:
`chats`, `outbox`.

Managers hold the marketing/merchandising grants plus `content.media`, `chats` and
`outbox`; the identity-level grants (`content.siteInfo`, `content.navigation`,
`content.pages`, `content.legal`, `content.seo`, `content.homeBuilder`) are admin-only
(`Permission::managerDefaults()` vs `Permission::all()`). Customers receive none of
them.

### I. Frontend wiring (V9)

| Client module | Surface |
| --- | --- |
| `services/http/content.ts` + `contentTransport.ts` | the public aggregate, admin list/read/versions, save/publish/unpublish/schedule/revert, page create + delete, completeness, preview |
| `services/http/media.ts` + `mediaTransport.ts` | library list, upload, replace, alt + folder, usage, safe delete, absolute download URL |
| `services/http/chat.ts` + `chatTransport.ts` | visitor thread/message/read, admin inbox, thread read, reply, status/assignee/note/order patch, staff options |
| `services/http/notification.ts` + `notificationTransport.ts` | bell, mark read, read-all, preferences, own history, outbox list/export/resend, templates get/update |

Each transport exposes `isBackend()` and branches on a module-local mode. Backend-only
primitives reject with `501 NOT_IMPLEMENTED … requires VITE_API_TRANSPORT=http` in demo
mode (media folders, private documents, byte replacement, the order link, the raw order
directory); `contentTransport.asMissing()` maps a `404 NOT_FOUND` to `null`/`[]` so
demo and server answer identically for an absent record.

Admin screens: `/admin/content` (hub), `/admin/content/pages`, `/admin/content/media`,
`/admin/content/:kind` (editor), `/admin/chats`, `/admin/outbox`. Storefront and admin
reads go through `hooks/useContent.ts` and `hooks/useCommunication.ts`; the `api`
facade publishes the demo realtime echo only when the transport is not backend.

Realtime: `ContentEvent` → `content.changed`; `ChatEvent` → `chat.message` /
`chat.read` on `chat:{uuid}` **and** `admin` (so a new visitor message moves the inbox
row and bumps the badge even with no thread open); `NotificationEvent` →
`notification.new` on `customer.{id}` / `admin`. A guest with no server-side session has
no authorized channel — those rows stay durable and are returned by the next bell fetch,
so the broadcast is an optimization, never the record of delivery.
`RealtimeClient` maps the events onto the `contentChanged` / chat / notification
invalidation domains. `ReverbTransport` (Pusher protocol) is selected when
`VITE_REALTIME_TRANSPORT=reverb`, or when that is unset and
`VITE_API_TRANSPORT=http` — and only when `VITE_REVERB_APP_KEY` is configured, so a
misconfigured deployment keeps the BroadcastChannel / dev-relay behaviour instead of a
socket that can only report `offline`.

### J. Verification

- `ContentContractTest` (10 feature tests): defaults seeder is insert-if-missing and
  populates media; the public aggregate excludes drafts and private media; save commits
  version history and authorizes per kind; stale `expectedVersion` rejected; unsafe
  payload rejected and revert restores a snapshot; lifecycle verbs move visibility and
  schedule; page ordering and page lifecycle enforced; media upload → replace → usage →
  safe delete; a non-image and a missing capability refused; completeness and preview
  guarded and reporting holes.
- `ChatContractTest` (9): empty browser gets an empty thread and a binding on open; a
  guessed visitor id cannot read or hijack another thread; visitor messages auto-reply
  once and count unread; staff inbox read/reply and the customer bell; inbox
  bookkeeping (status, assignee, note, order link); the `chats` capability gates the
  inbox; the error vocabulary matches the client contract; the per-visitor budget is
  enforced server-side; a signed-in customer rebinds their own thread.
- `NotificationContractTest` (24): status change queues one row per channel and rings
  the bell; internal statuses notify nobody; a guest order reaches the contacts typed at
  checkout; an unreachable order creates nothing; a channel opt-out stops that channel
  and is audited without contacts; an unknown recipient is subscribed to everything;
  `sent` only because the transport accepted it; a refusing transport retries then parks
  with its words; SMS without a gateway fails; disabled channels produce no row;
  empty copy is a failure; bell ownership, mark-read ownership, read-all count,
  preferences scope; outbox filtering, export, resend semantics; template listing,
  version bump, stale-editor refusal, seeded copy is what the next customer receives,
  idempotent seeding.
- Client: `v9TransportIsolation.test.ts`, `v9BackendMediaUpload.test.ts`,
  `communication.test.ts`, `content.test.ts`, `reverbTransport.test.ts`;
  `i18nKeys.test.ts` keeps the hy/ru parity for every new admin string.
- Live check against the dev database: after `migrate` + `ContentDefaultsSeeder`
  (21 content records, 12 media assets) + `NotificationTemplatesSeeder` (13 templates),
  `GET /api/v1/site/content` answers 200 with all 15 keys — 9 home blocks, 5 hero
  slides, 9 pages, 19 FAQ items in 5 categories, 12 media URLs — and a served media
  file answers `200 image/webp`.

### K. Still open after V9

> Superseded by **§8 (V10–V11)** below: the product-catalogue transport and the
> pending finance/treasury migrations are now closed. The remaining V9 bullets
> (browser Playwright evidence, empty seeded banner set) still stand.

- **Product-catalogue images.** The client has no backend product transport (the
  `api` facade spreads the demo catalogue and only categories are overridden), so
  `AdminProductMediaController` uploads and the PDP image gallery still read the demo
  catalogue. V9's library is authoritative for content, hero, banner and static-page
  media; wiring product images requires migrating the V3 catalogue slice.
- The dev MySQL database still has the V8.3 finance/treasury migrations pending. They
  are additive and out of V9 scope, so they were not run here.
- No browser (Playwright) evidence for the six admin routes in this environment.
- The seeded banner set is empty — parity with the client demo seed, not a gap;
  operators author banners in `/admin/content/banners`.

## 8. Backend V10–V11 Server Surface — Full Catalogue & Commerce Integration (2026-12-18)

V10 closes the last V9 gap: in HTTP mode the storefront and admin no longer read the
IndexedDB demo catalogue. Laravel is the sole authority for products, prices, stock,
orders and finances. `client/src/services/http/catalog.ts` + `catalogTransport.ts` map
backend payloads to the client `Product` shape with **no silent mock fallback**; the
`apiClient` facade routes every catalog read/write through the HTTP transport when
`VITE_API_TRANSPORT=http`.

### A. Public catalogue (`/api/v1/catalog`, no auth)

- `GET catalog/products` — paginated, filters (`categoryId`, `brandId`, attributes,
  price band, availability), sort, and real stock quantity per row.
- `GET catalog/products/{slug}` — PDP: price, gallery from `product_images`, best-seller
  and availability (`status`, `available_qty`) resolved server-side, never fabricated.
- `GET catalog/brands`, `GET catalog/categories` — real records.
- Search, suggestions, related, complementary, best-sellers and recently-viewed are
  served from the merchandising engine over real data (hy/ru); popularity and sales
  history come only from actual orders.

### B. Admin catalogue (`can.permission:products`)

- `POST/PUT/PATCH /admin/catalog/products` (create/edit, optimistic `expectedVersion`),
  `POST /admin/catalog/products/{id}/status` (publish/archive with the required-attribute
  gate), `POST /admin/catalog/products/{id}/images` (multipart media), bulk operations
  and CSV import/export.
- Publish gate: a product cannot go `published` until every required `category_attribute`
  is filled. `CatalogStructureSeeder` now seeds the real `select` `attribute_options`
  (mounting_type, material, …) so the gate is satisfiable without inventing specs.
- **Slug preservation (V10 fix):** on partial update, an absent `slug` key now preserves
  the existing product slug; an explicit `null` regenerates from SKU. Rule made
  `sometimes|nullable` in `ProductRequest`; `UpsertProduct` distinguishes
  absent-vs-null via `array_key_exists`.

### C. Inventory & finance alignment

- Live schema drift repaired: additive idempotent migration
  `2026_12_18_008000_add_currency_to_inventory_movements.php` restores the
  `inventory_movements.currency` column the model/migration declared but the dev DB lacked.
- `POST /admin/inventory/adjustments` (opening/receiving) accepts `unitCost` + `currency`.
- `OrderInventoryAllocation::warehouse()` relation added — `AdminOrderController` eager
  loads `allocations.warehouse:id,name`; its absence was 500-ing order confirmation.
- Admin payment intent creation (see §C above) completes the staff-recorded cash/bank flow.

### D. Local activation

- `client/.env` set to `VITE_API_TRANSPORT=http` with backend + Reverb URLs; V8.3
  finance/treasury migrations applied additively (no data reset).

### E. Verification (V10–V11)

- Live launch chain (`server/.run/e2e.sh`): **23/23 PASS** — brand → product → image
  upload → warehouse → stock receive → required attributes → publish → storefront serve →
  guest cart → checkout → place → admin confirm → intent → attempt → cash capture →
  processing → shipped → fulfilled → sales report + best-sellers + inventory.
- Server: pint **900 files PASS**, phpunit **195 tests / 1613 assertions OK**.
- Client: `tsc --noEmit` clean, `check-guards.mjs` **29 rules PASS**, `vitest run`
  **416 tests / 48 files PASS**.
