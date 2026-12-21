import { broadcastDomainEvent } from '../lib/queryKeys';
import { authApi } from './authApi';
import type {
  AdminAdjustOrderPromiseArgs,
  AdminAdjustStockArgs,
  AdminBulkDeleteDiscountArgs,
  AdminBulkDeleteProductsArgs,
  AdminBulkToggleDiscountArgs,
  AdminBulkToggleProductsArgs,
  AdminBulkUpdateMarkupArgs,
  AdminBulkUpdateOrderStatusArgs,
  AdminBulkUpdateProductsArgs,
  AdminCancelOrderArgs,
  AdminCreateBrandArgs,
  AdminCreateCategoryArgs,
  AdminCreateCouponArgs,
  AdminCreateProductArgs,
  AdminCreatePromoRuleArgs,
  AdminCreateVariantArgs,
  AdminDeleteBrandArgs,
  AdminDeleteCategoryArgs,
  AdminDeleteCouponArgs,
  AdminDeleteProductArgs,
  AdminDeletePromoRuleArgs,
  AdminDeleteUserArgs,
  AdminDeleteVariantArgs,
  AdminDuplicateProductArgs,
  AdminExportOutboxArgs,
  AdminGetAuditLogsArgs,
  AdminGetChatConversationsArgs,
  AdminGetChatMessagesArgs,
  AdminGetDiscountsArgs,
  AdminGetFinanceArgs,
  AdminGetNotificationTemplatesArgs,
  AdminGetOutboxArgs,
  AdminGetProductsArgs,
  AdminGetStaffUsersArgs,
  AdminGetStatsArgs,
  AdminGetUsersArgs,
  AdminGetVariantsArgs,
  AdminGlobalSearchArgs,
  AdminHandleCallbackArgs,
  AdminImportProductsCsvArgs,
  AdminMarkBackInStockNotifiedArgs,
  AdminModerateReviewArgs,
  AdminReorderCategoriesArgs,
  AdminReplyChatMessageArgs,
  AdminResendOutboxMessageArgs,
  AdminRestoreProductsArgs,
  AdminRestoreBrandArgs,
  AdminRestoreCategoryArgs,
  AdminSaveVariantImagesArgs,
  AdminBrandLifecycleArgs,
  AdminPurgeBrandArgs,
  AdminCategoryLifecycleArgs,
  AdminPurgeCategoryArgs,
  AdminRunProductOperationArgs,
  AdminSimulatePriceChangeArgs,
  AdminToggleProductArgs,
  AdminToggleUserBlockArgs,
  AdminUpdateBrandArgs,
  AdminUpdateCategoryArgs,
  AdminUpdateCouponArgs,
  AdminUpdateFinanceSettingsArgs,
  AdminUpdateLowStockThresholdArgs,
  AdminUpdateNotificationTemplateArgs,
  AdminUpdateOrderNoteArgs,
  AdminUpdateOrderPaymentStatusArgs,
  AdminUpdateOrderStatusArgs,
  AdminUpdateProductArgs,
  AdminUpdatePromoRuleArgs,
  AdminUpdateSettingsArgs,
  AdminUpdateUserNoteArgs,
  AdminUpdateUserRoleArgs,
  AdminUpdateVariantArgs,
  AdminValidateProductsCsvArgs,
  CancelMyOrderArgs,
  CreateAddressArgs,
  CreateCallbackRequestArgs,
  CreateOrderArgs,
  CreateProductReviewArgs,
  DeleteAddressArgs,
  DeleteMyAccountArgs,
  GetInAppNotificationsArgs,
  GetProductArgs,
  GetProductReviewsArgs,
  GetProductsArgs,
  GetVisitorChatConversationArgs,
  MarkAllInAppNotificationsReadArgs,
  MarkInAppNotificationReadArgs,
  MarkVisitorChatReadArgs,
  PublishContentRecordArgs,
  RequestPasswordResetArgs,
  RevertContentToVersionArgs,
  SaveContentDraftArgs,
  ScheduleContentRecordArgs,
  SendVisitorChatMessageArgs,
  SetDefaultAddressArgs,
  StartOrUpdateVisitorChatArgs,
  SubscribeBackInStockArgs,
  SubscribeNewsletterArgs,
  UnpublishContentRecordArgs,
  UpdateAddressArgs,
  UpdateMyNotificationPreferencesArgs,
  UpdateProfileArgs,
  ValidateCartLinesArgs,
} from './facadeContracts';
import { categoriesTransport } from './http/categoriesTransport';
import { catalogTransport } from './http/catalogTransport';
import { adminUsersTransport } from './http/adminUsersTransport';
import { inventoryTransport } from './http/inventoryTransport';
import { procurementTransport } from './http/procurementTransport';
import { pricingTransport } from './http/pricingTransport';
import { ordersTransport } from './http/ordersTransport';
import * as ordersHttp from './http/orders';
import { commerceV7Transport } from './http/commerceTransport';
import { crmTransport, financeV83Transport } from './http/financeV83Transport';
import { reportFinance, simulateFinance } from './http/finance';
import { contentTransport } from './http/contentTransport';
import { chatTransport, type ChatConversationPatch } from './http/chatTransport';
import {
  mediaTransport,
  type MediaUploadRequest,
} from './http/mediaTransport';
import { notificationTransport } from './http/notificationTransport';
import * as catalogHttp from './http/catalog';
import * as crmHttp from './http/crm';
import * as engagementHttp from './http/engagement';
import * as promotionsHttp from './http/promotions';
import * as wishlistHttp from './http/wishlist';
import * as auditHttp from './http/audit';
import * as dashboardHttp from './http/dashboard';
import { getRealtimeClient } from './realtime';
import { ApiError } from './types';
import type {
  AdminOrdersParams,
  Brand,
  CartCouponLine,
  CatalogFacetScope,
  CatalogFacets,
  Category,
  ContentKind,
  Coupon,
  LocalizedString,
  OperationResult,
  Order,
} from './types';

// Re-export the customer read-model types so admin UI depends on the facade
// (never services/http/crm directly).
export type { CustomerProfile, CustomerListItem } from './http/crm';

const COUPON_REASONS = [
  'not_started',
  'expired',
  'min_subtotal',
  'usage_limit',
  'per_user_limit',
] as const;

/** Legacy V1 admin coupon projection over the server's coupon resource. */
function toClientCoupon(c: {
  id: string;
  code: string;
  type: string | null;
  value: number | null;
  active: boolean;
  startsAt: string | null;
  expiresAt: string | null;
  minSubtotal: number | null;
  usageLimit: number | null;
  perUserLimit: number | null;
  usedCount: number;
  version: number;
}): Coupon {
  return {
    id: c.id,
    code: c.code,
    // Promotion/free-shipping coupons carry no legacy type; the coupon editor
    // shows them via the pricing surface, so the legacy list renders them as
    // fixed-0 rather than inventing a benefit shape.
    type: c.type === 'percent' ? 'percent' : 'fixed',
    value: c.value ?? 0,
    active: c.active,
    startsAt: c.startsAt ?? undefined,
    expiresAt: c.expiresAt ?? undefined,
    minSubtotal: c.minSubtotal ?? undefined,
    usageLimit: c.usageLimit ?? undefined,
    perUserLimit: c.perUserLimit ?? undefined,
    usedCount: c.usedCount,
    version: c.version,
  };
}

async function inventoryMutation(input: Parameters<typeof inventoryTransport.adminCommitInventory>[0]) {
  // The server announces stock and product changes over Reverb after commit, so
  // the facade never echoes a local event for a committed write (§6).
  return inventoryTransport.adminCommitInventory(input);
}

function purchaseMutation<T extends { id: string }>(
  run: () => Promise<OperationResult<T>>,
): Promise<OperationResult<T>> {
  return run();
}

/**
 * Operation receipts were an IndexedDB idempotency artifact of the demo layer.
 * The server is the only authority on what committed and exposes no receipt
 * endpoint, so recovery cannot be answered from the browser: the mutation is
 * re-run and the server replays or refuses it by operationId.
 */
async function adminGetOperationReceipt(
  _action: string,
  _operationId: string,
): Promise<{ entityId: string } | null> {
  throw new ApiError(
    501,
    'NOT_IMPLEMENTED',
    'Operation receipts are server-side; re-run the operation to reconcile',
  );
}

export const api = {
  adminGetOperationReceipt,

  // ---------------- AUTHENTICATION ----------------
  // Every identity operation speaks to `/api/v1/auth` with the HttpOnly cookie
  // and the CSRF synchronizer; there is no fallback of any kind.
  login: authApi.login,
  register: authApi.register,
  logout: authApi.logout,
  logoutAll: authApi.logoutAll,
  me: authApi.me,
  restoreSession: authApi.restoreSession,
  changePassword: authApi.changePassword,
  resetPassword: authApi.resetPassword,
  verifyEmail: authApi.verifyEmail,
  resendVerification: authApi.resendVerification,
  listSessions: authApi.listSessions,
  revokeSession: authApi.revokeSession,

  adminGetInventoryPlanning: (assumptions?: Parameters<typeof inventoryTransport.adminGetInventoryPlanning>[0]) =>
    inventoryTransport.adminGetInventoryPlanning(assumptions),
  adminCommitInventory: inventoryMutation,
  adminGetStockMovements: (productId?: string) => inventoryTransport.serverMovements(productId),
  // Staff manual-order workspace (§35): the same cart/checkout/PlaceOrder
  // pipeline as the storefront, scoped to a dedicated guest cart. The quote is
  // the server's honest projection; the commit fails closed (QUOTE_STALE) when
  // the reviewed numbers moved.
  adminQuoteOrder: (input: ordersHttp.ManualOrderInput) => ordersHttp.manualQuoteOrder(input),
  async adminCreateOrder(input: ordersHttp.ManualOrderPlaceInput) {
    const result = await ordersHttp.manualPlaceOrder(input);
    // The server announces order.created and stock.changed over Reverb after
    // commit, so the facade never echoes a local event for a committed write.
    return {
      value: ordersHttp.normalizeOrder(result.order),
      replayed: result.replayed,
      productIds: result.productIds,
    };
  },
  adminListCustomers: crmHttp.listDirectory,
  adminGetCustomer: crmHttp.getOverview,
  getCustomerPricingGroup: crmHttp.getPricingGroup,

  async adminSaveCustomer(...args: Parameters<typeof crmHttp.saveCustomer>) {
    const saved = await crmHttp.saveCustomer(...args);
    broadcastDomainEvent('customerChanged', saved.id);
    return saved;
  },

  async adminAssignCustomerGroup(...args: Parameters<typeof crmHttp.assignGroup>) {
    const res = await crmHttp.assignGroup(...args);
    // A tier changes the server's quotes, so the storefront caches must drop too.
    broadcastDomainEvent('customerChanged', args[0]);
    return res;
  },
  adminGetSuppliers: () => procurementTransport.adminGetSuppliers(),
  adminGetPurchases: () => procurementTransport.adminGetPurchases(),
  adminGetPurchase: (id: string) => procurementTransport.adminGetPurchase(id),
  adminGetProductReceipts: (productId: string) => procurementTransport.adminGetProductReceipts(productId),
  adminSaveSupplier: (input: Parameters<typeof procurementTransport.adminSaveSupplier>[0]) =>
    purchaseMutation(() => procurementTransport.adminSaveSupplier(input)),
  adminSavePurchase: (input: Parameters<typeof procurementTransport.adminSavePurchase>[0]) =>
    purchaseMutation(() => procurementTransport.adminSavePurchase(input)),
  adminSetPurchaseStatus: (input: Parameters<typeof procurementTransport.adminSetPurchaseStatus>[0]) =>
    purchaseMutation(() => procurementTransport.adminSetPurchaseStatus(input)),
  adminReceivePurchase: (input: Parameters<typeof procurementTransport.adminReceivePurchase>[0]) =>
    purchaseMutation(() => procurementTransport.adminReceivePurchase(input)),
  adminApplyPurchaseCost: (input: Parameters<typeof procurementTransport.adminApplyPurchaseCost>[0]) =>
    procurementTransport.adminApplyPurchaseCost(input),

  // ---------------- V4 INVENTORY & PROCUREMENT (backend-native surface) ----------------
  // Warehouse-aware reads/writes. Each call is a thin passthrough to the
  // transport, which rejects loudly rather than fabricating stock.
  inventoryApi: inventoryTransport,
  procurementApi: procurementTransport,

  // ---------------- V5 PRICING, PROMOTIONS & COUPONS (backend-native) -----
  // Authoritative commercial surface: every price, discount, coupon, tax and
  // quote comes from the server unchanged. There is never a silent fall back
  // to locally computed money (§36).
  pricingApi: pricingTransport,

  // ---------------- CATALOG (V10 §1) ---------------------------------------
  // The product catalog surface: every product, image, stock figure, price,
  // related set and best-seller ranking comes from the server unchanged. The
  // facade stays thin over the HTTP transport.
  getProducts: (params: GetProductsArgs[0]) => catalogTransport.getProducts(params),
  getProduct: (
    slug: string,
    options?: GetProductArgs[1],
  ) => catalogTransport.getProduct(slug, options),
  getProductsByIds: (ids: string[], activeOnly = false) => catalogTransport.getProductsByIds(ids, activeOnly),
  getSearchSuggestions: (query: string) => catalogTransport.getSearchSuggestions(query),
  getBrands: () => catalogTransport.getBrands(),
  getCatalogFacets: (scope: CatalogFacetScope = {}): Promise<CatalogFacets> =>
    catalogTransport.getCatalogFacets(scope),
  getRelatedProducts: (productId: string, limit = 4) => catalogTransport.getRelatedProducts(productId, limit),
  getFrequentlyBoughtTogether: (productId: string, limit = 3) =>
    catalogTransport.getFrequentlyBoughtTogether(productId, limit),
  getBestSellerProducts: (limit = 8) => catalogTransport.getBestSellerProducts(limit),
  adminGetProducts: (params: AdminGetProductsArgs[0]) =>
    catalogTransport.adminGetProducts(params),
  adminGetCategoryAttributes: catalogHttp.adminFetchCategoryAttributes,
  adminGetAttributes: (categoryId?: string) => catalogHttp.adminFetchAttributes(categoryId),
  adminCreateAttribute: (payload: Parameters<typeof catalogHttp.adminCreateAttribute>[0]) =>
    catalogHttp.adminCreateAttribute(payload),
  adminUpdateAttribute: (
    id: string,
    payload: Parameters<typeof catalogHttp.adminUpdateAttribute>[1],
  ) => catalogHttp.adminUpdateAttribute(id, payload),
  adminDeleteAttribute: (id: string) => catalogHttp.adminDeleteAttribute(id),
  adminCreateAttributeOption: (
    attributeId: string,
    payload: Parameters<typeof catalogHttp.adminCreateAttributeOption>[1],
  ) => catalogHttp.adminCreateAttributeOption(attributeId, payload),
  adminUpdateAttributeOption: (
    attributeId: string,
    optionId: string,
    payload: Parameters<typeof catalogHttp.adminUpdateAttributeOption>[2],
  ) => catalogHttp.adminUpdateAttributeOption(attributeId, optionId, payload),
  adminDeleteAttributeOption: (attributeId: string, optionId: string) =>
    catalogHttp.adminDeleteAttributeOption(attributeId, optionId),

  adminGetProduct: (id: string) => catalogTransport.adminGetProduct(id),

  // ---------------- V6 CART, CHECKOUT & ORDERS (backend-native) -----------
  // Authoritative commerce surface: every cart, checkout session, order and
  // saved address is the server's projection normalized into the
  // storefront shapes; a transport failure surfaces as an error, never as
  // locally invented money (§43).
  commerceApi: ordersTransport,

  // ---------------- V7 PAYMENTS, REFUNDS, RETURNS & DELIVERY (backend-native) --
  // Money movement is the server's alone: a transport failure is never silently
  // swallowed. Money stays integer minor end-to-end — UIs divide by 100 at
  // render time.
  commerceV7Api: commerceV7Transport,

  // ---------------- V8.3 TREASURY, REPORTS & CRM (backend-native) ----------
  // The treasury ledger, the §4 reports and the CRM work queue: methods without
  // a server verb reject with a clear NOT_IMPLEMENTED instead of rendering
  // invented balances, and a transport error surfaces as an error state (§6).
  financeV83Api: financeV83Transport,
  crmApi: crmTransport,

  // ---------------- ORDERS & CHECKOUT ----------------

  // Account reads route through the transport: the authoritative backend
  // projection, normalized into the storefront shapes.
  getMyOrders: () => ordersTransport.getMyOrders(),
  getMyOrder: (id: string) => ordersTransport.getMyOrder(id),
  getOrder: (orderId: string, phone: string) => ordersTransport.trackOrder(orderId, phone),

  // Admin console reads are the backend projection only. Server-side events
  // (Reverb) drive invalidation, so no local realtime echo is published for a
  // backend mutation — a real write is never double-broadcast.
  adminGetOrders: (params: AdminOrdersParams = {}) => ordersTransport.adminGetOrders(params),
  adminGetOrder: (id: string) => ordersTransport.adminGetOrder(id),
  // Cached global status counters for the unfiltered order directory (F32).
  adminGetOrderCounters: () => ordersTransport.adminOrderCounters(),

  async createOrder(payload: CreateOrderArgs[0]): Promise<Order> {
    // §6 — orders are placed through the checkout session (commerceApi), which
    // re-validates and fences stock server-side. The facade never mints an order
    // the ledger does not know.
    throw new ApiError(409, 'CHECKOUT_SESSION_REQUIRED', 'Orders are placed through the checkout session');
  },

  async cancelMyOrder(...args: CancelMyOrderArgs) {
    return ordersTransport.cancelMyOrder(args[0]);
  },

  adminUpdateOrderStatus: (...args: AdminUpdateOrderStatusArgs) =>
    ordersTransport.adminUpdateOrderStatus(...args),

  async adminUpdateOrderNote(...args: AdminUpdateOrderNoteArgs): Promise<Order> {
    // There is no note verb on the server: a staff note is recorded through the
    // audited amendment API. Writing one locally would diverge from the ledger.
    throw new ApiError(501, 'NOT_IMPLEMENTED', 'Staff notes are recorded through the order amendment API');
  },

  async adminAdjustOrderPromise(...args: AdminAdjustOrderPromiseArgs): Promise<Order> {
    // The delivery promise belongs to the delivery engine, which re-quotes and
    // re-assigns it; a facade-side date edit would never reach the courier.
    throw new ApiError(501, 'NOT_IMPLEMENTED', 'Delivery promises are owned by the delivery engine');
  },

  adminCancelOrder: (...args: AdminCancelOrderArgs) =>
    ordersTransport.adminCancelOrder(...args),

  async adminBulkUpdateOrderStatus(...args: AdminBulkUpdateOrderStatusArgs) {
    // No bulk verb server-side: each order runs the single audited transition
    // sequentially so one refusal never half-applies a hidden batch.
    const [ids, status, options] = args;
    const out: Order[] = [];
    for (const id of ids) {
      out.push(await ordersTransport.adminUpdateOrderStatus(id, status, undefined, { reason: options?.reason }));
    }
    return out;
  },

  async adminUpdateOrderPaymentStatus(...args: AdminUpdateOrderPaymentStatusArgs): Promise<Order> {
    // There is no such endpoint: payment_status derives from payment operations,
    // which is why the order screen links to the payment console instead.
    throw new ApiError(501, 'NOT_IMPLEMENTED', 'Payment status is changed through payment operations');
  },

  // ---------------- PRODUCTS, PRICING & STOCK ----------------
  // Admin catalog writes route through the catalog transport: the backend
  // projection (with real image media records). The server announces catalog
  // changes over Reverb, so a committed write is never applied
  // twice (§6).

  async adminCreateProduct(
    ...args: AdminCreateProductArgs
  ) {
    const created = await catalogTransport.adminCreateProduct(...args);
    return created;
  },

  async adminUpdateProduct(
    ...args: AdminUpdateProductArgs
  ) {
    const updated = await catalogTransport.adminUpdateProduct(...args);
    return updated;
  },

  async adminDeleteProduct(
    ...args: AdminDeleteProductArgs
  ) {
    await catalogTransport.adminDeleteProduct(...args);
  },

  async adminToggleProduct(
    ...args: AdminToggleProductArgs
  ) {
    const updated = await catalogTransport.adminToggleProduct(...args);
    return updated;
  },

  async adminBulkToggleProducts(
    ...args: AdminBulkToggleProductsArgs
  ) {
    await catalogTransport.adminBulkToggleProducts(...args);
  },

  async adminBulkUpdateMarkup(
    ...args: AdminBulkUpdateMarkupArgs
  ) {
    const updated = await catalogTransport.adminBulkUpdateMarkup(...args);
    return updated;
  },

  async adminBulkDeleteProducts(
    ...args: AdminBulkDeleteProductsArgs
  ) {
    await catalogTransport.adminBulkDeleteProducts(...args);
  },

  // The next product code is allocated by Laravel from the rows it already holds (§4).
  adminSuggestProductSku: catalogHttp.adminSuggestProductSku,

  async adminRunProductOperation(...args: AdminRunProductOperationArgs) {
    // The server announces catalog changes over Reverb after commit, so the
    // facade never echoes a local event for a committed write (§6).
    return catalogTransport.adminRunProductOperation(...args);
  },

  // ---- Variants (§11) — the existing ProductVariant architecture -----------

  async adminGetVariants(...args: AdminGetVariantsArgs) {
    return catalogTransport.adminGetVariants(...args);
  },

  async adminCreateVariant(...args: AdminCreateVariantArgs) {
    return catalogTransport.adminCreateVariant(...args);
  },

  async adminUpdateVariant(...args: AdminUpdateVariantArgs) {
    return catalogTransport.adminUpdateVariant(...args);
  },

  async adminDeleteVariant(...args: AdminDeleteVariantArgs) {
    await catalogTransport.adminDeleteVariant(...args);
  },

  async adminSaveVariantImages(...args: AdminSaveVariantImagesArgs) {
    return catalogTransport.adminSaveVariantImages(...args);
  },

  async adminDuplicateProduct(
    ...args: AdminDuplicateProductArgs
  ) {
    const created = await catalogTransport.adminDuplicateProduct(...args);
    return created;
  },

  async adminBulkUpdateProducts(
    ...args: AdminBulkUpdateProductsArgs
  ) {
    const updated = await catalogTransport.adminBulkUpdateProducts(...args);
    return updated;
  },

  async adminImportProductsCsv(
    ...args: AdminImportProductsCsvArgs
  ) {
    const created = await catalogTransport.adminImportProductsCsv(...args);
    return created;
  },

  adminValidateProductsCsv(...args: AdminValidateProductsCsvArgs) {
    return catalogTransport.adminValidateProductsCsv(...args);
  },

  async adminRestoreProducts(
    ...args: AdminRestoreProductsArgs
  ) {
    const restored = await catalogTransport.adminRestoreProducts(...args);
    if (restored.length === 0) return restored;
    return restored;
  },

  async adminAdjustStock(params: AdminAdjustStockArgs[0]) {
    return (await inventoryMutation({ productId: params.productId, operationId: params.operationId ?? '',
      expectedVersion: params.expectedVersion, change: { kind: 'adjust', delta: params.delta,
        reason: params.reason, note: params.note ?? '', variantId: params.variantId },
    })).value;
  },

  async adminUpdateLowStockThreshold(...[productId, threshold, operation]: AdminUpdateLowStockThresholdArgs) {
    return (await inventoryMutation({ productId, operationId: operation?.operationId ?? '',
      expectedVersion: operation?.expectedVersion, change: { kind: 'threshold', threshold },
    })).value;
  },

  // ---------------- DISCOUNTS, PROMO RULES, COUPONS ----------------
  // All three are projections over the unified promotion engine (Backend V5 §12-§17).
  // The server broadcasts `discount.changed` / `coupon.changed` after commit, so the
  // facade only keeps the local cache invalidation and never echoes an event.

  async adminBulkToggleDiscount(
    ...args: AdminBulkToggleDiscountArgs
  ) {
    const result = await promotionsHttp.bulkSetDiscountsActive(...args);
    broadcastDomainEvent('discountChanged', 'default');
    return result;
  },

  async adminBulkDeleteDiscount(
    ...args: AdminBulkDeleteDiscountArgs
  ) {
    const result = await promotionsHttp.bulkRemoveDiscounts(args[0]);
    broadcastDomainEvent('discountChanged', 'default');
    return result;
  },

  async adminCreatePromoRule(
    ...args: AdminCreatePromoRuleArgs
  ) {
    const rule = await promotionsHttp.createPromoRule(...args);
    broadcastDomainEvent('discountChanged', 'default');
    return rule;
  },

  async adminUpdatePromoRule(
    ...args: AdminUpdatePromoRuleArgs
  ) {
    const rule = await promotionsHttp.updatePromoRule(...args);
    broadcastDomainEvent('discountChanged', 'default');
    return rule;
  },

  async adminDeletePromoRule(
    ...args: AdminDeletePromoRuleArgs
  ) {
    await promotionsHttp.deletePromoRule(...args);
    broadcastDomainEvent('discountChanged', 'default');
  },

  async adminCreateCoupon(...args: AdminCreateCouponArgs) {
    const coupon = await promotionsHttp.createCouponLegacy(...args);
    broadcastDomainEvent('couponChanged', 'default');
    return coupon;
  },

  async adminUpdateCoupon(...args: AdminUpdateCouponArgs) {
    const coupon = await promotionsHttp.updateCouponLegacy(...args);
    broadcastDomainEvent('couponChanged', 'default');
    return coupon;
  },

  async adminDeleteCoupon(...args: AdminDeleteCouponArgs) {
    await promotionsHttp.deleteCouponLegacy(...args);
    broadcastDomainEvent('couponChanged', 'default');
  },

  // ---------------- CATEGORIES & BRANDS ----------------
  // The server is the one that announces `category.changed` (UpsertCategory
  // dispatches after commit), so the facade never echoes a category write.

  async getCategories() {
    return categoriesTransport.getCategories();
  },

  adminCreateCategory: (...args: AdminCreateCategoryArgs) =>
    categoriesTransport.adminCreateCategory(...args),

  adminUpdateCategory: (...args: AdminUpdateCategoryArgs) =>
    categoriesTransport.adminUpdateCategory(...args),

  adminDeleteCategory: (...args: AdminDeleteCategoryArgs) =>
    categoriesTransport.adminDeleteCategory(...args),

  adminReorderCategories: (...args: AdminReorderCategoriesArgs) =>
    categoriesTransport.adminReorderCategories(...args),

  adminListCategories: (archived?: boolean): Promise<Category[]> =>
    categoriesTransport.adminListCategories(archived),

  adminRestoreCategory: (...args: AdminRestoreCategoryArgs): Promise<Category> =>
    categoriesTransport.adminRestoreCategory(...args),

  adminCategoryLifecycle: (...args: AdminCategoryLifecycleArgs): Promise<Category> =>
    categoriesTransport.adminCategoryLifecycle(...args),

  adminPurgeCategory: (...args: AdminPurgeCategoryArgs): Promise<void> =>
    categoriesTransport.adminPurgeCategory(...args),

  adminListBrands: (archived?: boolean): Promise<Brand[]> =>
    catalogHttp.adminListBrands(archived),

  adminRestoreBrand: (...args: AdminRestoreBrandArgs): Promise<Brand> =>
    catalogHttp.adminRestoreBrand(...args),

  async adminCreateBrand(...args: AdminCreateBrandArgs) {
    const brand = await catalogHttp.adminCreateBrand(...args);
    broadcastDomainEvent('brandChanged', brand.id);
    return brand;
  },

  async adminUpdateBrand(...args: AdminUpdateBrandArgs) {
    const brand = await catalogHttp.adminUpdateBrand(...args);
    broadcastDomainEvent('brandChanged', brand.id);
    return brand;
  },

  async adminDeleteBrand(...args: AdminDeleteBrandArgs) {
    await catalogHttp.adminDeleteBrand(...args);
    broadcastDomainEvent('brandChanged', args[0]);
  },

  async adminBrandLifecycle(...args: AdminBrandLifecycleArgs) {
    const brand = await catalogHttp.adminBrandLifecycle(...args);
    broadcastDomainEvent('brandChanged', brand.id);
    return brand;
  },

  async adminPurgeBrand(...args: AdminPurgeBrandArgs) {
    await catalogHttp.adminPurgeBrand(...args);
    broadcastDomainEvent('brandChanged', args[0]);
  },

  // ---------------- SETTINGS & USERS ----------------

  /** Storefront projection: identity, delivery and thresholds, never cost inputs. */
  getPublicSettings: () => engagementHttp.fetchPublicSettings(),

  adminGetSettings: () => engagementHttp.fetchAdminSettings(),

  // The server owns the `settings.changed` broadcast (StoreSettingsService dispatches
  // EngagementEvent after commit), so no local echo happens here.
  async adminUpdateSettings(
    ...args: AdminUpdateSettingsArgs
  ) {
    const next = await engagementHttp.updateStoreSettings(args[0]);
    broadcastDomainEvent('settingsChanged', 'default');
    return next;
  },

  async adminUpdateFinanceSettings(
    ...args: AdminUpdateFinanceSettingsArgs
  ) {
    const next = await engagementHttp.updateFinanceSettings(args[0]);
    broadcastDomainEvent('settingsChanged', 'default');
    return next;
  },

  // §4 — the profitability report and the what-if simulator are computed
  // server-side from real orders and the owner's finance settings; the browser
  // only renders the projection. No IndexedDB business engine is involved.
  adminGetFinance: (period?: AdminGetFinanceArgs[0]) =>
    reportFinance(period),

  adminSimulatePriceChange: (
    input: AdminSimulatePriceChangeArgs[0],
    period?: AdminSimulatePriceChangeArgs[1],
  ) => simulateFinance(input, period),

  async adminGetUsers(...args: AdminGetUsersArgs) {
    return adminUsersTransport.list(...args);
  },

  async adminUpdateUserRole(
    ...args: AdminUpdateUserRoleArgs
  ) {
    const updated = await adminUsersTransport.updateRole(...args);
    broadcastDomainEvent('userChanged', updated.id);
    return updated;
  },

  async adminToggleUserBlock(
    ...args: AdminToggleUserBlockArgs
  ) {
    const updated = await adminUsersTransport.toggleBlock(...args);
    broadcastDomainEvent('userChanged', updated.id);
    return updated;
  },

  async adminDeleteUser(...args: AdminDeleteUserArgs) {
    await adminUsersTransport.remove(...args);
    broadcastDomainEvent('userChanged', args[0]);
  },

  async adminUpdateUserNote(
    ...args: AdminUpdateUserNoteArgs
  ) {
    const updated = await adminUsersTransport.updateNote(...args);
    broadcastDomainEvent('userChanged', updated.id);
    return updated;
  },

  async updateProfile(...args: UpdateProfileArgs) {
    const updated = await authApi.updateProfile(...args);
    broadcastDomainEvent('userChanged', updated.id);
    return updated;
  },

  async deleteMyAccount(...args: DeleteMyAccountArgs) {
    const res = await authApi.deleteMyAccount(...args);
    broadcastDomainEvent('userChanged');
    return res;
  },

  async requestPasswordReset(
    ...args: RequestPasswordResetArgs
  ) {
    const res = await authApi.requestPasswordReset(...args);
    broadcastDomainEvent('outboxChanged');
    return res;
  },

  async createAddress(...args: CreateAddressArgs) {
    const created = await ordersTransport.createAddress(...args);
    broadcastDomainEvent('userChanged', created.id);
    return created;
  },

  async updateAddress(...args: UpdateAddressArgs) {
    const updated = await ordersTransport.updateAddress(...args);
    broadcastDomainEvent('userChanged', updated.id);
    return updated;
  },

  async deleteAddress(...args: DeleteAddressArgs) {
    await ordersTransport.deleteAddress(...args);
    broadcastDomainEvent('userChanged', args[0]);
  },

  async setDefaultAddress(...args: SetDefaultAddressArgs) {
    const updated = await ordersTransport.setDefaultAddress(...args);
    broadcastDomainEvent('userChanged', updated.id);
    return updated;
  },

  async updateMyNotificationPreferences(
    ...args: UpdateMyNotificationPreferencesArgs
  ) {
    const updated = await notificationTransport.updatePreferences(args[0]);
    broadcastDomainEvent('outboxChanged');
    broadcastDomainEvent('userChanged');
    return updated;
  },

  async markInAppNotificationRead(
    ...args: MarkInAppNotificationReadArgs
  ) {
    const res = await notificationTransport.markRead(args[0]);
    broadcastDomainEvent('userChanged', args[0]);
    return res;
  },

  async markAllInAppNotificationsRead(
    ...args: MarkAllInAppNotificationsReadArgs
  ) {
    const res = await notificationTransport.markAllRead();
    broadcastDomainEvent('userChanged');
    return res;
  },

  // ---------------- REVIEWS, CALLBACKS & BACK IN STOCK ----------------
  // Every verb below round-trips Laravel. The server dispatches the `review.changed`
  // / `stock.changed` envelope itself (ProductReviewController, CallbackController,
  // NewsletterSubscriptionController, BackInStockSubscriptionController,
  // AdminModerationController), so there is no local realtime echo; the
  // `broadcastDomainEvent` calls only refresh the acting tab immediately instead of
  // waiting for its own Reverb round-trip.

  createProductReview: (...args: CreateProductReviewArgs) =>
    engagementHttp.createProductReview(args[0]),

  async adminModerateReview(
    ...args: AdminModerateReviewArgs
  ) {
    const review = await engagementHttp.moderateReview(args[0], args[1]);
    broadcastDomainEvent('reviewChanged', review.id);
    return review;
  },

  async createCallbackRequest(
    ...args: CreateCallbackRequestArgs
  ) {
    const callback = await engagementHttp.createCallback(args[0]);
    broadcastDomainEvent('moderationChanged', 'callback');
    return callback;
  },

  async adminHandleCallback(
    ...args: AdminHandleCallbackArgs
  ) {
    const callback = await engagementHttp.handleCallback(args[0]);
    broadcastDomainEvent('moderationChanged', 'callback');
    return callback;
  },

  subscribeBackInStock: (...args: SubscribeBackInStockArgs) =>
    engagementHttp.subscribeBackInStock(args[0]),

  async adminMarkBackInStockNotified(
    ...args: AdminMarkBackInStockNotifiedArgs
  ) {
    const updated = await engagementHttp.markBackInStockNotified(args[0]);
    broadcastDomainEvent('stockChanged', updated.productId);
    return updated;
  },

  async subscribeNewsletter(
    ...args: SubscribeNewsletterArgs
  ) {
    const sub = await engagementHttp.subscribeNewsletter(args[0], args[1]);
    broadcastDomainEvent('moderationChanged', sub.email);
    return sub;
  },

  // ---------------- LIVE CHAT, BELL & OUTBOX (V9 §3) ----------------
  // The server owns the thread, the read receipts, the bell and the delivery
  // ledger, and it announces every change over Reverb — so a committed write is
  // never announced twice from here. `broadcastDomainEvent` stays
  // unconditional: it only syncs this browser's other tabs and never claims a
  // delivery happened.

  async getVisitorChatConversation(
    ...args: GetVisitorChatConversationArgs
  ) {
    return chatTransport.getVisitorThread(args[0]);
  },

  async startOrUpdateVisitorChat(
    ...args: StartOrUpdateVisitorChatArgs
  ) {
    const res = await chatTransport.startThread(args[0]);
    const client = getRealtimeClient();
    client.registerOwnedChatConversation(res.conversation.id);
    // BUG-009: this write may have just bound the account to a thread that was
    // opened as a guest; re-authorize its private channel so replies arrive live.
    client.refreshChatAuthorization([res.conversation.id]);
    broadcastDomainEvent('chatChanged', res.conversation.id);
    return res;
  },

  async adminGetOutbox(...args: AdminGetOutboxArgs) {
    return notificationTransport.getOutbox(args[0]);
  },

  async adminExportOutbox(...args: AdminExportOutboxArgs) {
    return notificationTransport.exportOutbox(args[0]);
  },

  async adminResendOutboxMessage(
    ...args: AdminResendOutboxMessageArgs
  ) {
    const updated = await notificationTransport.resendOutbox(args[0]);
    broadcastDomainEvent('outboxChanged', updated.id);
    return updated;
  },

  async adminGetNotificationTemplates(
    ...args: AdminGetNotificationTemplatesArgs
  ) {
    return notificationTransport.getTemplates();
  },

  async adminUpdateNotificationTemplate(
    ...args: AdminUpdateNotificationTemplateArgs
  ) {
    const updated = await notificationTransport.updateTemplate(args[0], args[1]);
    broadcastDomainEvent('outboxChanged', args[0]);
    return updated;
  },

  async getMyNotificationPreferences() {
    return notificationTransport.getPreferences();
  },

  async getMyMessageHistory() {
    return notificationTransport.getHistory();
  },

  async getInAppNotifications(
    ...args: GetInAppNotificationsArgs
  ) {
    return notificationTransport.getInAppNotifications();
  },

  // The bell's write side (`markInAppNotificationRead`,
  // `markAllInAppNotificationsRead`) and the preference writer live with the
  // account mutations above: they are identity-scoped, not ledger-scoped.

  async sendVisitorChatMessage(
    ...args: SendVisitorChatMessageArgs
  ) {
    const res = await chatTransport.sendMessage(args[0]);
    const client = getRealtimeClient();
    client.registerOwnedChatConversation(res.conversation.id);
    // BUG-009: the server binds user_id on this authenticated write, which is
    // exactly what lets private-chat.{uuid} authorize the customer's subscriber;
    // re-ask the channel now so the next staff reply rides Reverb, not polling.
    client.refreshChatAuthorization([res.conversation.id]);
    return res;
  },

  async adminGetChatConversations(
    ...args: AdminGetChatConversationsArgs
  ) {
    return chatTransport.listConversations(args[0]);
  },

  async adminGetStaffUsers(...args: AdminGetStaffUsersArgs) {
    return chatTransport.staffOptions();
  },

  async adminReplyChatMessage(
    ...args: AdminReplyChatMessageArgs
  ) {
    const res = await chatTransport.reply(args[0], args[1]);
    broadcastDomainEvent('chatChanged', res.conversation.id);
    return res;
  },

  async adminUpdateChatConversation(
    conversationId: string,
    patch: ChatConversationPatch,
  ) {
    const updated = await chatTransport.updateConversation(conversationId, patch);
    broadcastDomainEvent('chatChanged', updated.id);
    return updated;
  },

  async markVisitorChatRead(
    ...args: MarkVisitorChatReadArgs
  ) {
    // The server records the receipt and broadcasts it; nothing is echoed here.
    await chatTransport.markRead(args[0]);
  },

  async adminGetChatMessages(
    ...args: AdminGetChatMessagesArgs
  ) {
    // Opening a thread IS the admin read receipt, which the server derives and
    // announces from this read.
    return chatTransport.getThread(args[0]);
  },

  // ---------------- CMS CONTENT (V9 §1) & MEDIA (V9 §2) ----------------
  // Every mutation is a thin write to the server, which is the one that
  // announces `content.changed` over Reverb, so every open tab (storefront +
  // admin) refreshes through the central invalidation map exactly once. Local
  // cross-tab sync stays with subscribeCrossTabDomainSync in the hooks.

  getPublicSiteContent() {
    return contentTransport.getPublicSiteContent();
  },

  previewSiteContent() {
    return contentTransport.previewSiteContent();
  },

  listContentRecords(kind?: ContentKind) {
    return contentTransport.listContentRecords(kind);
  },

  getContentRecord(key: string) {
    return contentTransport.getContentRecord(key);
  },

  listContentVersions(key: string) {
    return contentTransport.listContentVersions(key);
  },

  checkContentCompleteness() {
    return contentTransport.checkContentCompleteness();
  },

  createContentPage(input: Parameters<typeof contentTransport.createContentPage>[0]) {
    return contentTransport.createContentPage(input);
  },

  deleteContentPage(slug: string) {
    return contentTransport.deleteContentPage(slug);
  },

  saveContentDraft: (...args: SaveContentDraftArgs) =>
    contentTransport.saveContentDraft(args[0], args[1]),

  publishContentRecord: (...args: PublishContentRecordArgs) =>
    contentTransport.publishContentRecord(args[0], args[1]),

  unpublishContentRecord: (...args: UnpublishContentRecordArgs) =>
    contentTransport.unpublishContentRecord(args[0], args[1]),

  scheduleContentRecord: (...args: ScheduleContentRecordArgs) =>
    contentTransport.scheduleContentRecord(args[0], args[1], args[2], args[3]),

  revertContentToVersion: (...args: RevertContentToVersionArgs) =>
    contentTransport.revertContentToVersion(args[0], args[1]),

  listMediaAssets(params?: Parameters<typeof mediaTransport.listMediaAssets>[0]) {
    return mediaTransport.listMediaAssets(params);
  },

  createMediaAsset: (input: MediaUploadRequest) => mediaTransport.upload(input),

  /** Swaps the bytes behind an existing asset; the id (and every reference) survives. */
  replaceMediaAsset: (id: string, file: File) => mediaTransport.replace(id, file),

  updateMediaAssetAlt: (id: string, alt: LocalizedString, folder?: string) =>
    mediaTransport.updateAlt(id, alt, folder),

  getMediaAssetUsage(id: string) {
    return mediaTransport.getUsage(id);
  },

  deleteMediaAsset: (id: string) => mediaTransport.delete(id),

  // ---------------- V10 §6 FACADE AUDIT ------------------------------------

  // Wishlist (§2): the server owns the rows; the store's localStorage mirror
  // stays a UI convenience only.
  getWishlist: (ownerKey: string) => wishlistHttp.fetchWishlist(ownerKey),
  toggleWishlist: (ownerKey: string, productId: string) =>
    wishlistHttp.toggleWishlist(ownerKey, productId),
  mergeWishlist: (guestOwnerKey: string, userId: string) =>
    wishlistHttp.mergeWishlist(guestOwnerKey, userId),

  // Account addresses: the orders transport already maps /account/addresses.
  getMyAddresses: () => ordersTransport.getMyAddresses(),

  // Coupon administration reads through the V5 pricing engine.
  adminGetCoupons: () =>
    pricingTransport
      .listCoupons({ pageSize: 100 })
      .then((page) => page.items.map(toClientCoupon)),

  // Cart coupon validation against the server quote engine; the optional
  // lines let the server derive the eligible subtotal from real cart lines.
  async validateCoupon(
    code: string,
    subtotal: number,
    customerPhone?: string,
    lines?: CartCouponLine[],
  ) {
    const res = await pricingTransport.validateCoupon(
      code,
      lines?.map((l) => ({
        type: l.variantId ? ('variant' as const) : ('product' as const),
        id: l.variantId ?? l.productId,
        qty: l.qty,
      })),
    );
    const coupon = res.coupon;
    const couponType = coupon?.type;
    const reason =
      !res.valid &&
      typeof res.reason === 'string' &&
      (COUPON_REASONS as readonly string[]).includes(res.reason)
        ? (res.reason as (typeof COUPON_REASONS)[number])
        : undefined;
    return {
      valid: res.valid,
      // The server quote engine only emits 'percent'/'fixed'; the runtime
      // checks below gate the cast, mirroring the `reason` cast above.
      type:
        couponType === 'percent' || couponType === 'fixed'
          ? (couponType as 'percent' | 'fixed')
          : undefined,
      value: coupon?.value ?? undefined,
      discount: res.discount,
      minSubtotal: coupon?.minSubtotal ?? undefined,
      expiresAt: coupon?.expiresAt ?? undefined,
      reason,
    };
  },

  // Cart pre-validation runs against real catalog records — the ledger is the
  // only authority on what a sellable line may look like.
  validateCartLines: (lines: ValidateCartLinesArgs[0]) =>
    catalogHttp.validateCartLinesHttp(lines),

  // Security audit trail: the server's immutable log is the authority, and the
  // console's entity-type / search filters are served by the server query.
  adminGetAuditLogs: (params?: AdminGetAuditLogsArgs[0]) =>
    auditHttp.fetchAuditLogs(params),

  // Dashboard stats are composed from authoritative server surfaces (finance
  // reports, catalog, users, orders, audit); fields without a backend source
  // are omitted rather than fabricated (§6).
  adminGetStats: (period?: AdminGetStatsArgs[0]) =>
    dashboardHttp.fetchAdminStatsHttp(period),

  // ---------------- ENGAGEMENT, MODERATION & AGGREGATE READS ----------------
  // Every read below round-trips Laravel. `adminExportDatabase` /
  // `adminImportDatabase` are deliberately absent: they snapshotted the IndexedDB
  // business store, and authoritative backup/restore belongs to the deployment
  // scripts (deploy/scripts/backup.sh, restore.sh) over MySQL.
  getProductReviews: (...args: GetProductReviewsArgs) =>
    engagementHttp.fetchProductReviews(...args),
  adminGetReviews: () => engagementHttp.fetchReviewQueue(),
  adminGetNewsletterSubscribers: () => engagementHttp.fetchNewsletterSubscribers(),
  adminGetCallbacks: () => engagementHttp.fetchCallbackQueue(),
  adminGetBackInStock: () => engagementHttp.fetchBackInStockQueue(),
  adminGlobalSearch: (...args: AdminGlobalSearchArgs) =>
    engagementHttp.globalSearch(...args),
  adminGetUserOrderStats: () => engagementHttp.fetchUserOrderStats(),
  // Same authoritative aggregate, projected to the count the users table renders.
  adminGetUserOrderCounts: async () => {
    const stats = await engagementHttp.fetchUserOrderStats();
    return Object.fromEntries(
      Object.entries(stats).map(([userId, row]) => [userId, row.count]),
    );
  },
  adminGetOrderProductIds: () => engagementHttp.fetchOrderedProductIds(),
  getPromoRules: () => promotionsHttp.fetchPromoRules(),
  adminGetDiscounts: (...args: AdminGetDiscountsArgs) =>
    promotionsHttp.fetchProductDiscounts(...args),
};
