import { getOrCreateVisitorId } from '../lib/notifications';
import { broadcastDomainEvent } from '../lib/queryKeys';
import { authApi } from './authApi';
import * as mock from './mockApi';
import { categoriesTransport } from './http/categoriesTransport';
import { catalogTransport } from './http/catalogTransport';
import { adminUsersTransport } from './http/adminUsersTransport';
import { inventoryTransport } from './http/inventoryTransport';
import { procurementTransport } from './http/procurementTransport';
import { pricingTransport } from './http/pricingTransport';
import { ordersTransport } from './http/ordersTransport';
import { commerceV7Transport } from './http/commerceTransport';
import { crmTransport, financeV83Transport } from './http/financeV83Transport';
import { contentTransport } from './http/contentTransport';
import { chatTransport, type ChatConversationPatch } from './http/chatTransport';
import {
  mediaTransport,
  type MediaUploadRequest,
} from './http/mediaTransport';
import { notificationTransport } from './http/notificationTransport';
import * as catalogHttp from './http/catalog';
import * as wishlistHttp from './http/wishlist';
import * as auditHttp from './http/audit';
import * as dashboardHttp from './http/dashboard';
import { getApiTransport } from './http/client';
import * as purchases from './mockApiPurchases';
import * as inventory from './mockApiInventory';
import * as orders from './mockApiOrders';
import * as returns from './mockApiReturns';
import * as customers from './mockApiCustomers';
import { adminGetOperationReceipt } from './operationCore';
import { registerInAppNotificationListener } from './mockApiCommunication';
import {
  getRealtimeClient,
  type RealtimeEvent,
  type RealtimeTopic,
} from './realtime';
import { ApiError } from './types';
import type {
  AdminOrdersParams,
  CartCouponLine,
  ContentKind,
  Coupon,
  LocalizedString,
  OperationResult,
  Order,
} from './types';
import type { RetailEventType } from './realtime/types';

// Re-export the customer read-model types so admin UI depends on the facade
// (never services/mockApiCustomers directly) per the native-mockapi-ui guard.
export type { CustomerProfile, CustomerListItem } from './mockApiCustomers';

/**
 * §6: an operation with no backend counterpart must fail explicitly in http
 * mode — never silently served from the IndexedDB demo store. Demo mode keeps
 * the mock behaviour untouched.
 */
function backendUnsupported<T>(what: string, demo: () => Promise<T>): Promise<T> {
  if (getApiTransport() !== 'http') return demo();
  return Promise.reject(
    new ApiError(
      501,
      'NOT_IMPLEMENTED',
      `${what} has no backend counterpart and is disabled in http mode`,
    ),
  );
}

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

function makeEventId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function publishRealtime(
  partial: Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>,
): void {
  try {
  const client = getRealtimeClient();
  const fullEvent = {
    ...partial,
    id: makeEventId(),
    ts: Date.now(),
    actor: client.buildActor(),
    seq: client.nextSeq(partial.topic),
  } as RealtimeEvent;
  void client.publish(fullEvent).catch(() => undefined);
  } catch { /* Realtime failures must not turn a committed write into a failed request. */ }
}

/**
 * Publishes a single `content.changed` event on the public topic after a CMS
 * mutation commits, so every open tab refreshes through the central
 * invalidation map (`contentChanged`).
 */
function publishContentChanged(key: string, kind: string): void {
  publishRealtime({
    type: 'content.changed',
    topic: 'public',
    entityIds: [key],
    changedFields: [kind],
  } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
}

function getOrderCustomerTopic(
  order: Pick<Order, 'userId' | 'visitorId'>,
): RealtimeTopic | null {
  if (order.userId) return `customer:${order.userId}`;
  if (order.visitorId) return `customer:visitor:${order.visitorId}`;
  return null;
}

registerInAppNotificationListener((notification) => {
  const topic: RealtimeTopic | null = notification.userId
    ? `customer:${notification.userId}`
    : notification.visitorId
      ? `customer:visitor:${notification.visitorId}`
      : null;

  if (!topic) return;

  publishRealtime({
    type: 'notification.new',
    topic,
    payload: {
      notification,
      targetUserId: notification.userId,
      targetVisitorId: notification.visitorId,
    },
  } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
});

/**
 * Unified API facade over IndexedDB mockApi with post-commit realtime event publishing.
 * Swappable to a REST/HTTP implementation without changing hooks or UI components.
 */
async function retailMutation<T extends { id: string }>(
  resultPromise: Promise<OperationResult<T>>, type: RetailEventType, stock = false,
): Promise<OperationResult<T>> {
  const result = await resultPromise;
  if (!result.replayed) {
    publishRealtime({ type, topic: 'admin', entityIds: [result.value.id] } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    if (stock && result.productIds.length) publishRealtime({
      type: 'stock.changed', topic: 'public', entityIds: result.productIds, changedFields: ['stock'],
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
  }
  return result;
}

async function inventoryMutation(input: Parameters<typeof inventory.adminCommitInventory>[0]) {
  const result = await inventoryTransport.adminCommitInventory(input);
  // Backend mode: the server publishes stock/product changes after commit.
  // Only the IndexedDB demo echoes here, so a real write is never double-broadcast.
  if (!inventoryTransport.isBackend() && !result.replayed) publishRealtime({
    type: input.change.kind === 'adjust' ? 'stock.changed' : 'product.changed',
    topic: input.change.kind === 'adjust' ? 'public' : 'admin',
    entityIds: result.productIds,
    changedFields: [input.change.kind === 'adjust' ? 'stock' : input.change.kind === 'threshold' ? 'lowStockThreshold' : 'supplierId'],
  } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
  return result;
}

async function purchaseMutation<T extends { id: string }>(
  run: () => Promise<OperationResult<T>>, type: RetailEventType, stock = false,
): Promise<OperationResult<T>> {
  const result = await run();
  if (!procurementTransport.isBackend() && !result.replayed) {
    publishRealtime({ type, topic: 'admin', entityIds: [result.value.id] } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    if (stock && result.productIds.length) publishRealtime({
      type: 'stock.changed', topic: 'public', entityIds: result.productIds, changedFields: ['stock'],
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
  }
  return result;
}

export const api = {
  ...mock,
  adminGetOperationReceipt,

  // ---------------- AUTHENTICATION ----------------
  // Selected by `VITE_AUTH_MODE`. `backend` uses the HttpOnly cookie + CSRF
  // token against `/api/v1/auth`; `demo` keeps the IndexedDB mock. The two are
  // never mixed and there is no silent fallback from one to the other.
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

  adminGetInventoryPlanning: (assumptions?: Parameters<typeof inventory.adminGetInventoryPlanning>[0]) =>
    inventoryTransport.adminGetInventoryPlanning(assumptions),
  adminCommitInventory: inventoryMutation,
  adminGetStockMovements: (productId?: string) =>
    inventoryTransport.isBackend()
      ? inventoryTransport.serverMovements(productId)
      : mock.adminGetStockMovements(productId),
  adminQuoteOrder: orders.adminQuoteOrder,
  adminListReturns: returns.adminListReturns,
  adminGetReturn: returns.adminGetReturn,
  adminGetReturnEligibility: returns.adminGetReturnEligibility,
  adminCreateReturn: (input: unknown) => retailMutation(returns.adminCreateReturn(input), 'return.changed' as RetailEventType),
  adminApproveReturn: (input: unknown) => retailMutation(returns.adminApproveReturn(input), 'return.changed' as RetailEventType),
  adminRejectReturn: (input: unknown) => retailMutation(returns.adminRejectReturn(input), 'return.changed' as RetailEventType),
  adminReceiveReturn: (input: unknown) => retailMutation(returns.adminReceiveReturn(input), 'return.changed' as RetailEventType, true),
  adminRecordRefund: (input: unknown) => retailMutation(returns.adminRecordRefund(input), 'return.changed' as RetailEventType),
  computeSuggestedRefund: returns.computeSuggestedRefund,
  adminListCustomers: customers.adminListCustomers,
  adminGetCustomer: customers.adminGetCustomer,
  getCustomerPricingGroup: customers.getCustomerPricingGroup,
  adminSaveCustomer: (input: Parameters<typeof customers.adminSaveCustomer>[0]) =>
    retailMutation(customers.adminSaveCustomer(input), 'customer.changed' as RetailEventType),
  adminAssignCustomerGroup: (input: unknown) =>
    retailMutation(customers.adminAssignCustomerGroup(input), 'customer.changed' as RetailEventType),
  async adminCreateOrder(input: Parameters<typeof orders.adminCreateOrder>[0]) {
    const result = await orders.adminCreateOrder(input);
    if (!result.replayed) {
      const order = result.value;
      publishRealtime({
        type: 'order.created', topic: 'admin', entityIds: [order.id],
        hint: { userId: order.userId, status: order.status, total: order.total, source: order.source },
        version: order.version,
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
      if (result.productIds.length) publishRealtime({
        type: 'stock.changed', topic: 'public', entityIds: result.productIds, changedFields: ['stock'],
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    return result;
  },
  adminGetSuppliers: () => procurementTransport.adminGetSuppliers(),
  adminGetPurchases: () => procurementTransport.adminGetPurchases(),
  adminGetPurchase: (id: string) => procurementTransport.adminGetPurchase(id),
  adminGetProductReceipts: (productId: string) => procurementTransport.adminGetProductReceipts(productId),
  adminSaveSupplier: (input: Parameters<typeof purchases.adminSaveSupplier>[0]) =>
    purchaseMutation(() => procurementTransport.adminSaveSupplier(input), 'supplier.changed'),
  adminSavePurchase: (input: Parameters<typeof purchases.adminSavePurchase>[0]) =>
    purchaseMutation(() => procurementTransport.adminSavePurchase(input), 'purchase.changed'),
  adminSetPurchaseStatus: (input: Parameters<typeof purchases.adminSetPurchaseStatus>[0]) =>
    purchaseMutation(() => procurementTransport.adminSetPurchaseStatus(input), 'purchase.changed'),
  adminReceivePurchase: (input: Parameters<typeof purchases.adminReceivePurchase>[0]) =>
    purchaseMutation(() => procurementTransport.adminReceivePurchase(input), 'purchase.changed', true),
  async adminApplyPurchaseCost(input: Parameters<typeof purchases.adminApplyPurchaseCost>[0]) {
    const result = await procurementTransport.adminApplyPurchaseCost(input);
    if (!procurementTransport.isBackend() && !result.replayed) publishRealtime({ type: 'product.changed', topic: 'admin', entityIds: result.productIds,
      changedFields: ['cost'], hint: { adminOnly: true },
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    return result;
  },

  // ---------------- V4 INVENTORY & PROCUREMENT (backend-native surface) ----------------
  // Warehouse-aware reads/writes with no demo equivalent. Each call is a thin
  // passthrough to the transport; screens use these in backend mode, and the
  // transport rejects loudly in demo mode rather than fabricating stock.
  inventoryApi: inventoryTransport,
  procurementApi: procurementTransport,

  // ---------------- V5 PRICING, PROMOTIONS & COUPONS (backend-native) -----
  // Authoritative commercial surface. In backend mode every price, discount,
  // coupon, tax and quote comes from the server unchanged; in demo mode the
  // backend-only methods reject loudly and the storefront keeps its isolated
  // demo pricing. There is never a silent fall back to mock money (§36).
  pricingApi: pricingTransport,

  // ---------------- CATALOG (V10 §1) ---------------------------------------
  // The product catalog surface. In backend mode every product, image, stock
  // figure, price, related set and best-seller ranking comes from the server
  // unchanged; in demo mode the same methods fall through to IndexedDB. There is
  // never a silent fallback from a real backend response to demo merchandise.
  // The transport selector owns the mode decision, so the facade stays thin.
  getProducts: (params: Parameters<typeof mock.getProducts>[0]) => catalogTransport.getProducts(params),
  getProduct: (
    slug: string,
    options?: Parameters<typeof mock.getProduct>[1],
  ) => catalogTransport.getProduct(slug, options),
  getProductsByIds: (ids: string[], activeOnly = false) => catalogTransport.getProductsByIds(ids, activeOnly),
  getSearchSuggestions: (query: string) => catalogTransport.getSearchSuggestions(query),
  getBrands: () => catalogTransport.getBrands(),
  getRelatedProducts: (productId: string, limit = 4) => catalogTransport.getRelatedProducts(productId, limit),
  getFrequentlyBoughtTogether: (productId: string, limit = 3) =>
    catalogTransport.getFrequentlyBoughtTogether(productId, limit),
  getBestSellerProducts: (limit = 8) => catalogTransport.getBestSellerProducts(limit),
  getSitemapEntries: () => catalogTransport.getSitemapEntries(),
  adminGetProducts: (params: Parameters<typeof mock.adminGetProducts>[0]) =>
    catalogTransport.adminGetProducts(params),
  adminGetProduct: (id: string) => catalogTransport.adminGetProduct(id),

  // ---------------- V6 CART, CHECKOUT & ORDERS (backend-native) -----------
  // Authoritative commerce surface. In backend mode every cart, checkout session,
  // order and saved address is the server's projection normalized into the
  // storefront shapes; in demo mode the same methods fall through to IndexedDB.
  // There is never a silent fallback from a real backend response to demo money (§43).
  commerceApi: ordersTransport,

  // ---------------- V7 PAYMENTS, REFUNDS, RETURNS & DELIVERY (backend-native) --
  // Money movement has no demo counterpart: in demo mode every V7 method rejects
  // loudly instead of fabricating a capture, a refund or an RMA; in http mode a
  // transport failure is never silently swallowed into mock state. Money stays
  // integer minor end-to-end — UIs divide by 100 at render time.
  commerceV7Api: commerceV7Transport,

  // ---------------- V8.3 TREASURY, REPORTS & CRM (backend-native) ----------
  // The treasury ledger, the §4 reports and the CRM work queue have no demo
  // counterpart at all: in demo mode every method rejects with a clear
  // NOT_IMPLEMENTED instead of rendering invented balances, and in http mode a
  // transport error surfaces as an error state rather than mock data (§6).
  financeV83Api: financeV83Transport,
  crmApi: crmTransport,

  // ---------------- ORDERS & CHECKOUT ----------------

  // Account reads route through the transport: identical demo behavior offline,
  // the authoritative backend projection once VITE_API_TRANSPORT=http.
  getMyOrders: () => ordersTransport.getMyOrders(),
  getMyOrder: (id: string) => ordersTransport.getMyOrder(id),
  getOrder: (orderId: string, phone: string) => ordersTransport.trackOrder(orderId, phone),

  // Admin console reads: the backend projection in http mode, the demo DB
  // otherwise. Server-side events (Reverb) drive invalidation in backend mode,
  // so no local realtime echo is published for backend mutations.
  adminGetOrders: (params: AdminOrdersParams = {}) =>
    ordersTransport.isBackend() ? ordersTransport.adminGetOrders(params) : mock.adminGetOrders(params),
  adminGetOrder: (id: string) =>
    ordersTransport.isBackend() ? ordersTransport.adminGetOrder(id) : mock.adminGetOrder(id),

  async createOrder(payload: Parameters<typeof mock.createOrder>[0]) {
    // Backend mode places orders through the checkout session (commerceApi);
    // the demo writer must never mint an order the server does not know.
    if (ordersTransport.isBackend()) {
      throw new ApiError(409, 'CHECKOUT_SESSION_REQUIRED', 'Orders are placed through the checkout session in backend mode');
    }
    const visitorId = payload.visitorId || getOrCreateVisitorId();
    const order = await mock.createOrder({ ...payload, visitorId });

    publishRealtime({
      type: 'order.created',
      topic: 'admin',
      entityIds: [order.id],
      hint: {
        userId: order.userId,
        visitorId: order.visitorId,
        status: order.status,
        total: order.total,
      },
      version: order.version,
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);

    const customerTopic = getOrderCustomerTopic(order);
    if (customerTopic) {
      publishRealtime({
        type: 'order.created',
        topic: customerTopic,
        entityIds: [order.id],
        hint: { userId: order.userId, status: order.status, total: order.total },
        version: order.version,
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }

    publishRealtime({
      type: 'stock.changed',
      topic: 'public',
      entityIds: Array.from(new Set(order.items.map((i) => i.productId))),
      changedFields: ['stock'],
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);

    return order;
  },

  async cancelMyOrder(...args: Parameters<typeof mock.cancelMyOrder>) {
    const order = await ordersTransport.cancelMyOrder(args[0]);
    if (ordersTransport.isBackend()) return order;
    publishRealtime({
      type: 'order.status',
      topic: 'admin',
      entityIds: [order.id],
      changedFields: ['status'],
      hint: { userId: order.userId, status: order.status },
      version: order.version,
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);

    const customerTopic = getOrderCustomerTopic(order);
    if (customerTopic) {
      publishRealtime({
        type: 'order.status',
        topic: customerTopic,
        entityIds: [order.id],
        changedFields: ['status'],
        hint: { userId: order.userId, status: order.status },
        version: order.version,
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }

    publishRealtime({
      type: 'stock.changed',
      topic: 'public',
      entityIds: Array.from(new Set(order.items.map((i) => i.productId))),
      changedFields: ['stock'],
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);

    return order;
  },

  async adminUpdateOrderStatus(
    ...args: Parameters<typeof mock.adminUpdateOrderStatus>
  ) {
    if (ordersTransport.isBackend()) return ordersTransport.adminUpdateOrderStatus(...args);
    const order = await mock.adminUpdateOrderStatus(...args);
    const status = args[1];
    publishRealtime({
      type: 'order.status',
      topic: 'admin',
      entityIds: [order.id],
      changedFields: ['status'],
      hint: { userId: order.userId, status: order.status },
      version: order.version,
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);

    const customerTopic = getOrderCustomerTopic(order);
    if (customerTopic) {
      publishRealtime({
        type: 'order.status',
        topic: customerTopic,
        entityIds: [order.id],
        changedFields: ['status'],
        hint: { userId: order.userId, status: order.status },
        version: order.version,
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }

    if (status === 'cancelled' || status === 'returned') {
      publishRealtime({
        type: 'stock.changed',
        topic: 'public',
        entityIds: Array.from(new Set(order.items.map((i) => i.productId))),
        changedFields: ['stock'],
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }

    return order;
  },

  async adminUpdateOrderNote(
    ...args: Parameters<typeof mock.adminUpdateOrderNote>
  ) {
    if (ordersTransport.isBackend()) {
      throw new ApiError(501, 'NOT_IMPLEMENTED', 'Staff notes are recorded through the order amendment API');
    }
    const order = await mock.adminUpdateOrderNote(...args);
    publishRealtime({
      type: 'order.status',
      topic: 'admin',
      entityIds: [order.id],
      changedFields: ['note'],
      hint: { userId: order.userId, status: order.status },
      version: order.version,
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    return order;
  },

  async adminAdjustOrderPromise(
    ...args: Parameters<typeof mock.adminAdjustOrderPromise>
  ) {
    if (ordersTransport.isBackend()) {
      throw new ApiError(501, 'NOT_IMPLEMENTED', 'Delivery promises are owned by the delivery engine in backend mode');
    }
    const order = await mock.adminAdjustOrderPromise(...args);
    publishRealtime({
      type: 'order.status',
      topic: 'admin',
      entityIds: [order.id],
      changedFields: ['promisedDate'],
      hint: { userId: order.userId, status: order.status },
      version: order.version,
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);

    const customerTopic = getOrderCustomerTopic(order);
    if (customerTopic) {
      publishRealtime({
        type: 'order.status',
        topic: customerTopic,
        entityIds: [order.id],
        changedFields: ['promisedDate'],
        hint: { userId: order.userId, status: order.status },
        version: order.version,
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    return order;
  },

  async adminCancelOrder(...args: Parameters<typeof mock.adminCancelOrder>) {
    if (ordersTransport.isBackend()) return ordersTransport.adminCancelOrder(...args);
    const order = await mock.adminCancelOrder(...args);
    publishRealtime({
      type: 'order.status',
      topic: 'admin',
      entityIds: [order.id],
      changedFields: ['status'],
      hint: { userId: order.userId, status: order.status },
      version: order.version,
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);

    const customerTopic = getOrderCustomerTopic(order);
    if (customerTopic) {
      publishRealtime({
        type: 'order.status',
        topic: customerTopic,
        entityIds: [order.id],
        changedFields: ['status'],
        hint: { userId: order.userId, status: order.status },
        version: order.version,
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }

    publishRealtime({
      type: 'stock.changed',
      topic: 'public',
      entityIds: Array.from(new Set(order.items.map((i) => i.productId))),
      changedFields: ['stock'],
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);

    return order;
  },

  async adminBulkUpdateOrderStatus(
    ...args: Parameters<typeof mock.adminBulkUpdateOrderStatus>
  ) {
    if (ordersTransport.isBackend()) {
      // No bulk verb server-side: each order runs the single audited transition
      // sequentially so one refusal never half-applies a hidden batch.
      const [ids, status, options] = args;
      const out: Order[] = [];
      for (const id of ids) {
        out.push(await ordersTransport.adminUpdateOrderStatus(id, status, undefined, { reason: options?.reason }));
      }
      return out;
    }
    const updatedOrders = await mock.adminBulkUpdateOrderStatus(...args);
    const status = args[1];
    publishRealtime({
      type: 'order.status',
      topic: 'admin',
      entityIds: updatedOrders.map((o) => o.id),
      changedFields: ['status'],
      hint: { status },
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);

    const customerTopics = new Set<RealtimeTopic>();
    const restockedProducts = new Set<string>();
    for (const order of updatedOrders) {
      const topic = getOrderCustomerTopic(order);
      if (topic) customerTopics.add(topic);
      if (status === 'cancelled' || status === 'returned') {
        for (const item of order.items) restockedProducts.add(item.productId);
      }
    }
    for (const topic of customerTopics) {
      publishRealtime({
        type: 'order.status',
        topic,
        entityIds: updatedOrders.map((o) => o.id),
        changedFields: ['status'],
        hint: { status },
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    if (restockedProducts.size > 0) {
      publishRealtime({
        type: 'stock.changed',
        topic: 'public',
        entityIds: Array.from(restockedProducts),
        changedFields: ['stock'],
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    return updatedOrders;
  },

  async simulateOrderPayment(
    ...args: Parameters<typeof mock.simulateOrderPayment>
  ) {
    // The simulator is a demo-only affordance; real settlement is the payment engine.
    if (ordersTransport.isBackend()) {
      throw new ApiError(501, 'NOT_IMPLEMENTED', 'Payment simulation is unavailable in backend mode');
    }
    const order = await mock.simulateOrderPayment(...args);
    publishRealtime({
      type: 'payment.status',
      topic: 'admin',
      entityIds: [order.id],
      changedFields: ['paymentStatus'],
      hint: { userId: order.userId, paymentStatus: order.paymentStatus },
      version: order.version,
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);

    const customerTopic = getOrderCustomerTopic(order);
    if (customerTopic) {
      publishRealtime({
        type: 'payment.status',
        topic: customerTopic,
        entityIds: [order.id],
        changedFields: ['paymentStatus'],
        hint: { userId: order.userId, paymentStatus: order.paymentStatus },
        version: order.version,
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    return order;
  },

  async adminUpdateOrderPaymentStatus(
    ...args: Parameters<typeof mock.adminUpdateOrderPaymentStatus>
  ) {
    if (ordersTransport.isBackend()) {
      throw new ApiError(501, 'NOT_IMPLEMENTED', 'Payment status is changed through payment operations in backend mode');
    }
    const order = await mock.adminUpdateOrderPaymentStatus(...args);
    publishRealtime({
      type: 'payment.status',
      topic: 'admin',
      entityIds: [order.id],
      changedFields: ['paymentStatus'],
      hint: { userId: order.userId, paymentStatus: order.paymentStatus },
      version: order.version,
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);

    const customerTopic = getOrderCustomerTopic(order);
    if (customerTopic) {
      publishRealtime({
        type: 'payment.status',
        topic: customerTopic,
        entityIds: [order.id],
        changedFields: ['paymentStatus'],
        hint: { userId: order.userId, paymentStatus: order.paymentStatus },
        version: order.version,
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    return order;
  },

  // ---------------- PRODUCTS, PRICING & STOCK ----------------
  // Admin catalog writes route through the catalog transport: the backend
  // projection (with real image media records) in http mode, the demo writer
  // otherwise. In backend mode the server announces catalog changes over Reverb,
  // so the local echo below is demo-only and a committed write is never applied
  // twice (§6).

  async adminCreateProduct(
    ...args: Parameters<typeof mock.adminCreateProduct>
  ) {
    const created = await catalogTransport.adminCreateProduct(...args);
    if (!catalogTransport.isBackend()) {
      publishRealtime({
        type: 'product.changed',
        topic: 'public',
        entityIds: [created.id],
        hint: {
          slug: created.slug,
          active: created.active,
          price: created.price,
          stock: created.stock,
        },
        version: created.version,
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    return created;
  },

  async adminUpdateProduct(
    ...args: Parameters<typeof mock.adminUpdateProduct>
  ) {
    const updated = await catalogTransport.adminUpdateProduct(...args);
    if (!catalogTransport.isBackend()) {
      publishRealtime({
        type: 'product.changed',
        topic: 'public',
        entityIds: [updated.id],
        changedFields: Object.keys(args[1]),
        hint: {
          slug: updated.slug,
          active: updated.active,
          price: updated.price,
          originalPrice: updated.originalPrice,
          stock: updated.stock,
        },
        version: updated.version,
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    return updated;
  },

  async adminDeleteProduct(
    ...args: Parameters<typeof mock.adminDeleteProduct>
  ) {
    await catalogTransport.adminDeleteProduct(...args);
    if (!catalogTransport.isBackend()) {
      publishRealtime({
        type: 'product.changed',
        topic: 'public',
        entityIds: [args[0]],
        changedFields: ['deleted'],
        hint: { active: false },
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
  },

  async adminToggleProduct(
    ...args: Parameters<typeof mock.adminToggleProduct>
  ) {
    const updated = await catalogTransport.adminToggleProduct(...args);
    if (!catalogTransport.isBackend()) {
      publishRealtime({
        type: 'product.changed',
        topic: 'public',
        entityIds: [updated.id],
        changedFields: ['active'],
        hint: { slug: updated.slug, active: updated.active },
        version: updated.version,
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    return updated;
  },

  async adminBulkToggleProducts(
    ...args: Parameters<typeof mock.adminBulkToggleProducts>
  ) {
    await catalogTransport.adminBulkToggleProducts(...args);
    if (!catalogTransport.isBackend()) {
      publishRealtime({
        type: 'product.changed',
        topic: 'public',
        entityIds: args[0],
        changedFields: ['active'],
        hint: { active: args[1] },
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
  },

  async adminBulkUpdateMarkup(
    ...args: Parameters<typeof mock.adminBulkUpdateMarkup>
  ) {
    const updated = await catalogTransport.adminBulkUpdateMarkup(...args);
    if (!catalogTransport.isBackend()) {
      publishRealtime({
        type: 'price.changed',
        topic: 'public',
        entityIds: args[0],
        changedFields: ['markupPercent', 'price'],
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    return updated;
  },

  async adminBulkDeleteProducts(
    ...args: Parameters<typeof mock.adminBulkDeleteProducts>
  ) {
    await catalogTransport.adminBulkDeleteProducts(...args);
    if (!catalogTransport.isBackend()) {
      publishRealtime({
        type: 'product.changed',
        topic: 'public',
        entityIds: args[0],
        changedFields: ['deleted'],
        hint: { active: false },
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
  },

  async adminRunProductOperation(...args: Parameters<typeof mock.adminRunProductOperation>) {
    const results = await catalogTransport.adminRunProductOperation(...args);
    const changed = results.filter((row) => !row.errorCode && !row.replayed);
    if (!catalogTransport.isBackend() && args[1] === false && changed.length > 0) {
      publishRealtime({
        type: 'product.changed',
        topic: 'public',
        entityIds: changed.map((row) => row.after?.id ?? row.id),
        changedFields: args[0].operation.kind === 'delete' ? ['deleted'] : ['price', 'stock', 'active'],
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    return results;
  },

  async adminDuplicateProduct(
    ...args: Parameters<typeof mock.adminDuplicateProduct>
  ) {
    const created = await catalogTransport.adminDuplicateProduct(...args);
    if (!catalogTransport.isBackend()) {
      publishRealtime({
        type: 'product.changed',
        topic: 'public',
        entityIds: [created.id],
        hint: { slug: created.slug, active: created.active },
        version: created.version,
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    return created;
  },

  async adminBulkUpdateProducts(
    ...args: Parameters<typeof mock.adminBulkUpdateProducts>
  ) {
    const updated = await catalogTransport.adminBulkUpdateProducts(...args);
    if (!catalogTransport.isBackend()) {
      publishRealtime({
        type: 'product.changed',
        topic: 'public',
        entityIds: updated.map((p) => p.id),
        changedFields: Object.keys(args[1]),
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    return updated;
  },

  async adminImportProductsCsv(
    ...args: Parameters<typeof mock.adminImportProductsCsv>
  ) {
    const created = await catalogTransport.adminImportProductsCsv(...args);
    if (!catalogTransport.isBackend()) {
      publishRealtime({
        type: 'product.changed',
        topic: 'public',
        entityIds: created.map((p) => p.id),
        changedFields: ['imported'],
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    return created;
  },

  adminValidateProductsCsv(...args: Parameters<typeof mock.adminValidateProductsCsv>) {
    return catalogTransport.adminValidateProductsCsv(...args);
  },

  async adminRestoreProducts(
    ...args: Parameters<typeof mock.adminRestoreProducts>
  ) {
    const restored = await catalogTransport.adminRestoreProducts(...args);
    if (restored.length === 0) return restored;
    if (!catalogTransport.isBackend()) {
      publishRealtime({
        type: 'product.changed',
        topic: 'public',
        entityIds: restored.map((p) => p.id),
        changedFields: ['restored'],
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    return restored;
  },

  async adminAdjustStock(params: Parameters<typeof mock.adminAdjustStock>[0]) {
    return (await inventoryMutation({ productId: params.productId, operationId: params.operationId ?? '',
      expectedVersion: params.expectedVersion, change: { kind: 'adjust', delta: params.delta,
        reason: params.reason, note: params.note ?? '', variantId: params.variantId },
    })).value;
  },

  async adminUpdateLowStockThreshold(...[productId, threshold, operation]: Parameters<typeof mock.adminUpdateLowStockThreshold>) {
    return (await inventoryMutation({ productId, operationId: operation?.operationId ?? '',
      expectedVersion: operation?.expectedVersion, change: { kind: 'threshold', threshold },
    })).value;
  },

  // ---------------- DISCOUNTS, PROMO RULES, COUPONS ----------------

  async adminBulkToggleDiscount(
    ...args: Parameters<typeof mock.adminBulkToggleDiscount>
  ) {
    const updated = await mock.adminBulkToggleDiscount(...args);
    publishRealtime({
      type: 'discount.changed',
      topic: 'public',
      entityIds: args[0],
      changedFields: ['discount.active'],
      hint: { productIds: args[0], active: args[1] },
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    return updated;
  },

  async adminBulkDeleteDiscount(
    ...args: Parameters<typeof mock.adminBulkDeleteDiscount>
  ) {
    const updated = await mock.adminBulkDeleteDiscount(...args);
    publishRealtime({
      type: 'discount.changed',
      topic: 'public',
      entityIds: args[0],
      changedFields: ['discount'],
      hint: { productIds: args[0] },
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    return updated;
  },

  async adminCreatePromoRule(
    ...args: Parameters<typeof mock.adminCreatePromoRule>
  ) {
    const rule = await mock.adminCreatePromoRule(...args);
    publishRealtime({
      type: 'discount.changed',
      topic: 'public',
      entityIds: [rule.id],
      changedFields: ['promoRules'],
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    return rule;
  },

  async adminUpdatePromoRule(
    ...args: Parameters<typeof mock.adminUpdatePromoRule>
  ) {
    const rule = await mock.adminUpdatePromoRule(...args);
    publishRealtime({
      type: 'discount.changed',
      topic: 'public',
      entityIds: [rule.id],
      changedFields: ['promoRules'],
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    return rule;
  },

  async adminDeletePromoRule(
    ...args: Parameters<typeof mock.adminDeletePromoRule>
  ) {
    await mock.adminDeletePromoRule(...args);
    publishRealtime({
      type: 'discount.changed',
      topic: 'public',
      entityIds: [args[0]],
      changedFields: ['promoRules'],
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
  },

  async adminCreateCoupon(...args: Parameters<typeof mock.adminCreateCoupon>) {
    const coupon = await mock.adminCreateCoupon(...args);
    publishRealtime({
      type: 'coupon.changed',
      topic: 'public',
      entityIds: [coupon.id],
      hint: { code: coupon.code, active: coupon.active },
      version: coupon.version,
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    return coupon;
  },

  async adminUpdateCoupon(...args: Parameters<typeof mock.adminUpdateCoupon>) {
    const coupon = await mock.adminUpdateCoupon(...args);
    publishRealtime({
      type: 'coupon.changed',
      topic: 'public',
      entityIds: [coupon.id],
      hint: { code: coupon.code, active: coupon.active },
      version: coupon.version,
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    return coupon;
  },

  async adminDeleteCoupon(...args: Parameters<typeof mock.adminDeleteCoupon>) {
    await mock.adminDeleteCoupon(...args);
    publishRealtime({
      type: 'coupon.changed',
      topic: 'public',
      entityIds: [args[0]],
      changedFields: ['deleted'],
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
  },

  // ---------------- CATEGORIES & BRANDS ----------------
  // Categories are the first slice served by the backend. The transport selector
  // decides between IndexedDB (default) and `/api/v1/categories`; when the server
  // answered, IT publishes `category.changed`, so the facade must not echo it.

  async getCategories() {
    return (await categoriesTransport.getCategories()).value;
  },

  async adminCreateCategory(
    ...args: Parameters<typeof mock.adminCreateCategory>
  ) {
    const result = await categoriesTransport.adminCreateCategory(...args);
    if (result.source === 'mock') {
      publishRealtime({
        type: 'category.changed',
        topic: 'public',
        entityIds: [result.value.id],
        version: result.value.version,
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    return result.value;
  },

  async adminUpdateCategory(
    ...args: Parameters<typeof mock.adminUpdateCategory>
  ) {
    const result = await categoriesTransport.adminUpdateCategory(...args);
    if (result.source === 'mock') {
      publishRealtime({
        type: 'category.changed',
        topic: 'public',
        entityIds: [result.value.id],
        version: result.value.version,
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    return result.value;
  },

  async adminDeleteCategory(
    ...args: Parameters<typeof mock.adminDeleteCategory>
  ) {
    const result = await categoriesTransport.adminDeleteCategory(...args);
    if (result.source === 'mock') {
      publishRealtime({
        type: 'category.changed',
        topic: 'public',
        entityIds: [args[0]],
        changedFields: ['deleted'],
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
  },

  async adminReorderCategories(
    ...args: Parameters<typeof mock.adminReorderCategories>
  ) {
    const result = await categoriesTransport.adminReorderCategories(...args);
    if (result.source === 'mock') {
      publishRealtime({
        type: 'category.changed',
        topic: 'public',
        entityIds: args[1],
        changedFields: ['order'],
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    return result.value;
  },

  async adminCreateBrand(...args: Parameters<typeof mock.adminCreateBrand>) {
    const brand = await mock.adminCreateBrand(...args);
    publishRealtime({
      type: 'brand.changed',
      topic: 'public',
      entityIds: [brand.id],
      version: brand.version,
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    return brand;
  },

  async adminUpdateBrand(...args: Parameters<typeof mock.adminUpdateBrand>) {
    const brand = await mock.adminUpdateBrand(...args);
    publishRealtime({
      type: 'brand.changed',
      topic: 'public',
      entityIds: [brand.id],
      version: brand.version,
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    return brand;
  },

  async adminDeleteBrand(...args: Parameters<typeof mock.adminDeleteBrand>) {
    await mock.adminDeleteBrand(...args);
    publishRealtime({
      type: 'brand.changed',
      topic: 'public',
      entityIds: [args[0]],
      changedFields: ['deleted'],
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
  },

  // ---------------- SETTINGS & USERS ----------------

  async adminUpdateSettings(
    ...args: Parameters<typeof mock.adminUpdateSettings>
  ) {
    const next = await mock.adminUpdateSettings(...args);
    publishRealtime({
      type: 'settings.changed',
      topic: 'public',
      entityIds: ['default'],
      changedFields: [
        'freeShippingThreshold',
        'shippingMethods',
        'paymentMethods',
        'communication',
        'vatRate',
        'wholesaleDiscountPercent',
        'vipDiscountPercent',
        // Run D: global volume ladder + wholesale minimum-order value flow through
        // the same settingsChanged domain (invalidates storeSettings + customerPricingGroup).
        'volumeTiers',
        'wholesaleMinOrderValue',
        // Marked so the realtime client also refreshes delivery-derived views
        // (chips, filter counts, cart and an open checkout).
        'delivery',
      ],
      hint: { publicSafe: true },
      version: next.version,
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    return next;
  },

  async adminUpdateFinanceSettings(
    ...args: Parameters<typeof mock.adminUpdateFinanceSettings>
  ) {
    const next = await mock.adminUpdateFinanceSettings(...args);
    publishRealtime({
      type: 'settings.changed',
      topic: 'admin',
      entityIds: ['default'],
      changedFields: ['finance', 'vatRate'],
      hint: { adminOnly: true },
      version: next.version,
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    broadcastDomainEvent('settingsChanged', 'default');
    return next;
  },

  async adminGetUsers(...args: Parameters<typeof mock.adminGetUsers>) {
    return adminUsersTransport.list(...args);
  },

  async adminUpdateUserRole(
    ...args: Parameters<typeof mock.adminUpdateUserRole>
  ) {
    const updated = await adminUsersTransport.updateRole(...args);
    publishRealtime({
      type: 'user.changed',
      topic: 'admin',
      entityIds: [updated.id],
      changedFields: ['role'],
      hint: { adminOnly: true },
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    broadcastDomainEvent('userChanged', updated.id);
    return updated;
  },

  async adminToggleUserBlock(
    ...args: Parameters<typeof mock.adminToggleUserBlock>
  ) {
    const updated = await adminUsersTransport.toggleBlock(...args);
    publishRealtime({
      type: 'user.changed',
      topic: 'admin',
      entityIds: [updated.id],
      changedFields: ['blocked'],
      hint: { adminOnly: true },
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    broadcastDomainEvent('userChanged', updated.id);
    return updated;
  },

  async adminDeleteUser(...args: Parameters<typeof mock.adminDeleteUser>) {
    await adminUsersTransport.remove(...args);
    publishRealtime({
      type: 'user.changed',
      topic: 'admin',
      entityIds: [args[0]],
      changedFields: ['deleted'],
      hint: { adminOnly: true },
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    broadcastDomainEvent('userChanged', args[0]);
  },

  async adminUpdateUserNote(
    ...args: Parameters<typeof mock.adminUpdateUserNote>
  ) {
    const updated = await adminUsersTransport.updateNote(...args);
    publishRealtime({
      type: 'user.changed',
      topic: 'admin',
      entityIds: [updated.id],
      changedFields: ['note'],
      hint: { adminOnly: true },
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    broadcastDomainEvent('userChanged', updated.id);
    return updated;
  },

  async updateProfile(...args: Parameters<typeof mock.updateProfile>) {
    const updated = await authApi.updateProfile(...args);
    broadcastDomainEvent('userChanged', updated.id);
    return updated;
  },

  async deleteMyAccount(...args: Parameters<typeof mock.deleteMyAccount>) {
    const res = await authApi.deleteMyAccount(...args);
    broadcastDomainEvent('userChanged');
    return res;
  },

  async requestPasswordReset(
    ...args: Parameters<typeof mock.requestPasswordReset>
  ) {
    const res = await authApi.requestPasswordReset(...args);
    broadcastDomainEvent('outboxChanged');
    return res;
  },

  async createAddress(...args: Parameters<typeof mock.createAddress>) {
    const created = await ordersTransport.createAddress(...args);
    broadcastDomainEvent('userChanged', created.id);
    return created;
  },

  async updateAddress(...args: Parameters<typeof mock.updateAddress>) {
    const updated = await ordersTransport.updateAddress(...args);
    broadcastDomainEvent('userChanged', updated.id);
    return updated;
  },

  async deleteAddress(...args: Parameters<typeof mock.deleteAddress>) {
    await ordersTransport.deleteAddress(...args);
    broadcastDomainEvent('userChanged', args[0]);
  },

  async setDefaultAddress(...args: Parameters<typeof mock.setDefaultAddress>) {
    const updated = await ordersTransport.setDefaultAddress(...args);
    broadcastDomainEvent('userChanged', updated.id);
    return updated;
  },

  async updateMyNotificationPreferences(
    ...args: Parameters<typeof mock.updateMyNotificationPreferences>
  ) {
    const updated = await notificationTransport.updatePreferences(args[0]);
    broadcastDomainEvent('outboxChanged');
    broadcastDomainEvent('userChanged');
    return updated;
  },

  async markInAppNotificationRead(
    ...args: Parameters<typeof mock.markInAppNotificationRead>
  ) {
    const res = await notificationTransport.markRead(args[0], args[1]);
    broadcastDomainEvent('userChanged', args[0]);
    return res;
  },

  async markAllInAppNotificationsRead(
    ...args: Parameters<typeof mock.markAllInAppNotificationsRead>
  ) {
    const res = await notificationTransport.markAllRead(args[0]);
    broadcastDomainEvent('userChanged');
    return res;
  },

  // ---------------- REVIEWS, CALLBACKS & BACK IN STOCK ----------------

  async createProductReview(
    ...args: Parameters<typeof mock.createProductReview>
  ) {
    const review = await backendUnsupported(
      'Product review creation',
      () => mock.createProductReview(...args),
    );
    publishRealtime({
      type: 'review.changed',
      topic: 'admin',
      entityIds: [review.id],
      hint: { productId: review.productId, status: review.status },
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    if (review.status === 'approved') {
      publishRealtime({
        type: 'review.changed',
        topic: 'public',
        entityIds: [review.id],
        hint: { productId: review.productId, status: review.status },
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    return review;
  },

  async adminModerateReview(
    ...args: Parameters<typeof mock.adminModerateReview>
  ) {
    const review = await backendUnsupported(
      'Review moderation',
      () => mock.adminModerateReview(...args),
    );
    publishRealtime({
      type: 'review.changed',
      topic: 'public',
      entityIds: [review.id],
      hint: { productId: review.productId, status: review.status },
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    publishRealtime({
      type: 'review.changed',
      topic: 'admin',
      entityIds: [review.id],
      hint: { productId: review.productId, status: review.status },
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    return review;
  },

  async createCallbackRequest(
    ...args: Parameters<typeof mock.createCallbackRequest>
  ) {
    const callback = await backendUnsupported(
      'Callback requests',
      () => mock.createCallbackRequest(...args),
    );
    publishRealtime({
      type: 'review.changed',
      topic: 'admin',
      entityIds: [callback.id],
      changedFields: ['callback'],
      hint: { productId: 'callback', status: callback.status },
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    return callback;
  },

  async adminHandleCallback(
    ...args: Parameters<typeof mock.adminHandleCallback>
  ) {
    const callback = await backendUnsupported(
      'Callback handling',
      () => mock.adminHandleCallback(...args),
    );
    publishRealtime({
      type: 'review.changed',
      topic: 'admin',
      entityIds: [callback.id],
      changedFields: ['callback'],
      hint: { productId: 'callback', status: callback.status },
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    return callback;
  },

  async subscribeBackInStock(
    ...args: Parameters<typeof mock.subscribeBackInStock>
  ) {
    const entry = await backendUnsupported(
      'Back-in-stock subscriptions',
      () => mock.subscribeBackInStock(...args),
    );
    publishRealtime({
      type: 'stock.changed',
      topic: 'admin',
      entityIds: [entry.productId],
      changedFields: ['backInStock'],
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    return entry;
  },

  async adminMarkBackInStockNotified(
    ...args: Parameters<typeof mock.adminMarkBackInStockNotified>
  ) {
    const updated = await backendUnsupported(
      'Back-in-stock notifications',
      () => mock.adminMarkBackInStockNotified(...args),
    );
    publishRealtime({
      type: 'stock.changed',
      topic: 'admin',
      entityIds: [updated.productId],
      changedFields: ['backInStock'],
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    return updated;
  },

  async subscribeNewsletter(
    ...args: Parameters<typeof mock.subscribeNewsletter>
  ) {
    const sub = await backendUnsupported(
      'Newsletter subscription',
      () => mock.subscribeNewsletter(...args),
    );
    publishRealtime({
      type: 'review.changed',
      topic: 'admin',
      entityIds: [sub.email],
      changedFields: ['newsletter'],
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    broadcastDomainEvent('moderationChanged', sub.email);
    return sub;
  },

  // ---------------- LIVE CHAT, BELL & OUTBOX (V9 §3) ----------------
  // Selected by `VITE_API_TRANSPORT`. In backend mode the server owns the thread,
  // the read receipts, the bell and the delivery ledger, and it announces every
  // change over Reverb — so the local echoes below are demo-only and a committed
  // write is never announced twice. `broadcastDomainEvent` stays unconditional:
  // it only syncs this browser's other tabs and never claims a delivery happened.

  async getVisitorChatConversation(
    ...args: Parameters<typeof mock.getVisitorChatConversation>
  ) {
    return chatTransport.getVisitorThread(args[0]);
  },

  async startOrUpdateVisitorChat(
    ...args: Parameters<typeof mock.startOrUpdateVisitorChat>
  ) {
    const res = await chatTransport.startThread(args[0]);
    getRealtimeClient().registerOwnedChatConversation(res.conversation.id);
    if (!chatTransport.isBackend()) {
      publishRealtime({
        type: 'chat.read',
        topic: 'admin',
        payload: {
          conversationId: res.conversation.id,
          visitorId: res.conversation.visitorId,
          readerRole: 'visitor',
          readAt: res.conversation.updatedAt,
        },
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    broadcastDomainEvent('chatChanged', res.conversation.id);
    return res;
  },

  async adminGetOutbox(...args: Parameters<typeof mock.adminGetOutbox>) {
    return notificationTransport.getOutbox(args[0]);
  },

  async adminExportOutbox(...args: Parameters<typeof mock.adminExportOutbox>) {
    return notificationTransport.exportOutbox(args[0]);
  },

  async adminResendOutboxMessage(
    ...args: Parameters<typeof mock.adminResendOutboxMessage>
  ) {
    const updated = await notificationTransport.resendOutbox(args[0]);
    broadcastDomainEvent('outboxChanged', updated.id);
    return updated;
  },

  async adminGetNotificationTemplates(
    ...args: Parameters<typeof mock.adminGetNotificationTemplates>
  ) {
    return notificationTransport.getTemplates();
  },

  async adminUpdateNotificationTemplate(
    ...args: Parameters<typeof mock.adminUpdateNotificationTemplate>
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
    ...args: Parameters<typeof mock.getInAppNotifications>
  ) {
    return notificationTransport.getInAppNotifications(args[0]);
  },

  // The bell's write side (`markInAppNotificationRead`,
  // `markAllInAppNotificationsRead`) and the preference writer live with the
  // account mutations above: they are identity-scoped, not ledger-scoped.

  async sendVisitorChatMessage(
    ...args: Parameters<typeof mock.sendVisitorChatMessage>
  ) {
    const res = await chatTransport.sendMessage(args[0]);
    getRealtimeClient().registerOwnedChatConversation(res.conversation.id);
    const latestMsg = res.messages[res.messages.length - 1];
    // Demo only: in backend mode the server announces the message over Reverb.
    if (latestMsg && !chatTransport.isBackend()) {
      publishRealtime({
        type: 'chat.message',
        topic: 'admin',
        payload: {
          conversationId: res.conversation.id,
          visitorId: res.conversation.visitorId,
          userId: res.conversation.userId,
          message: latestMsg,
          unreadByAdmin: res.conversation.unreadByAdmin,
          unreadByVisitor: res.conversation.unreadByVisitor,
        },
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);

      publishRealtime({
        type: 'chat.message',
        topic: `chat:${res.conversation.id}`,
        payload: {
          conversationId: res.conversation.id,
          visitorId: res.conversation.visitorId,
          userId: res.conversation.userId,
          message: latestMsg,
          unreadByAdmin: res.conversation.unreadByAdmin,
          unreadByVisitor: res.conversation.unreadByVisitor,
        },
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    return res;
  },

  async adminGetChatConversations(
    ...args: Parameters<typeof mock.adminGetChatConversations>
  ) {
    return chatTransport.listConversations(args[0]);
  },

  async adminGetStaffUsers(...args: Parameters<typeof mock.adminGetStaffUsers>) {
    return chatTransport.staffOptions();
  },

  async adminReplyChatMessage(
    ...args: Parameters<typeof mock.adminReplyChatMessage>
  ) {
    const res = await chatTransport.reply(args[0], args[1]);
    if (!chatTransport.isBackend()) {
      publishRealtime({
        type: 'chat.message',
        topic: 'admin',
        payload: {
          conversationId: res.conversation.id,
          visitorId: res.conversation.visitorId,
          userId: res.conversation.userId,
          message: res.message,
          unreadByAdmin: res.conversation.unreadByAdmin,
          unreadByVisitor: res.conversation.unreadByVisitor,
        },
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);

      publishRealtime({
        type: 'chat.message',
        topic: `chat:${res.conversation.id}`,
        payload: {
          conversationId: res.conversation.id,
          visitorId: res.conversation.visitorId,
          userId: res.conversation.userId,
          message: res.message,
          unreadByAdmin: res.conversation.unreadByAdmin,
          unreadByVisitor: res.conversation.unreadByVisitor,
        },
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    broadcastDomainEvent('chatChanged', res.conversation.id);
    return res;
  },

  async adminUpdateChatConversation(
    conversationId: string,
    patch: ChatConversationPatch,
  ) {
    const updated = await chatTransport.updateConversation(conversationId, patch);
    if (!chatTransport.isBackend()) {
      publishRealtime({
        type: 'chat.read',
        topic: 'admin',
        payload: {
          conversationId: updated.id,
          visitorId: updated.visitorId,
          readerRole: 'staff',
          readAt: new Date().toISOString(),
        },
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
      publishRealtime({
        type: 'chat.read',
        topic: `chat:${updated.id}`,
        payload: {
          conversationId: updated.id,
          visitorId: updated.visitorId,
          readerRole: 'staff',
          readAt: new Date().toISOString(),
        },
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    broadcastDomainEvent('chatChanged', updated.id);
    return updated;
  },

  async markVisitorChatRead(
    ...args: Parameters<typeof mock.markVisitorChatRead>
  ) {
    const visitorId = args[0];
    await chatTransport.markRead(visitorId);
    if (chatTransport.isBackend()) return;
    // Demo only: nothing announces the receipt but this tab, and the conversation
    // id it must name comes from the thread itself.
    const res = await chatTransport.getVisitorThread(visitorId);
    if (res.conversation) {
      getRealtimeClient().registerOwnedChatConversation(res.conversation.id);
      publishRealtime({
        type: 'chat.read',
        topic: 'admin',
        payload: {
          conversationId: res.conversation.id,
          visitorId,
          readerRole: 'visitor',
          readAt: new Date().toISOString(),
        },
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
      publishRealtime({
        type: 'chat.read',
        topic: `chat:${res.conversation.id}`,
        payload: {
          conversationId: res.conversation.id,
          visitorId,
          readerRole: 'visitor',
          readAt: new Date().toISOString(),
        },
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
  },

  async adminGetChatMessages(
    ...args: Parameters<typeof mock.adminGetChatMessages>
  ) {
    const conversationId = args[0];
    const res = await chatTransport.getThread(conversationId);
    // Opening a thread IS the admin read receipt, so the inbox counters move.
    if (!chatTransport.isBackend()) {
      publishRealtime({
        type: 'chat.read',
        topic: 'admin',
        payload: {
          conversationId,
          visitorId: res.conversation.visitorId,
          readerRole: 'staff',
          readAt: new Date().toISOString(),
        },
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
      publishRealtime({
        type: 'chat.read',
        topic: `chat:${conversationId}`,
        payload: {
          conversationId,
          visitorId: res.conversation.visitorId,
          readerRole: 'staff',
          readAt: new Date().toISOString(),
        },
      } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    }
    return res;
  },

  async adminImportDatabase(
    ...args: Parameters<typeof mock.adminImportDatabase>
  ) {
    const res = await backendUnsupported(
      'Database import',
      () => mock.adminImportDatabase(...args),
    );
    publishRealtime({
      type: 'product.changed',
      topic: 'public',
      entityIds: ['backup'],
      changedFields: ['backupRestored'],
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    publishRealtime({
      type: 'settings.changed',
      topic: 'public',
      entityIds: ['default'],
      changedFields: ['backupRestored'],
      hint: { publicSafe: true },
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    publishRealtime({
      type: 'user.changed',
      topic: 'admin',
      entityIds: ['backup'],
      changedFields: ['backupRestored'],
      hint: { adminOnly: true },
    } as Omit<RealtimeEvent, 'id' | 'ts' | 'actor' | 'seq'>);
    broadcastDomainEvent('backupRestored');
    return res;
  },

  // ---------------- CMS CONTENT (V9 §1) & MEDIA (V9 §2) ----------------
  // Selected by `VITE_API_TRANSPORT`. Each mutation still publishes ONE
  // `content.changed` event on the public topic so every open tab (storefront +
  // admin) refreshes via the central invalidation map — but in backend mode the
  // server is the one that announces it over Reverb, so the local echo is skipped
  // and a committed change is never applied twice. Cross-tab sync for the demo is
  // handled by subscribeCrossTabDomainSync in the hooks.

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

  async saveContentDraft(
    ...args: Parameters<typeof mock.saveContentDraft>
  ) {
    const record = await contentTransport.saveContentDraft(args[0], args[1]);
    if (!contentTransport.isBackend()) publishContentChanged(record.key, record.kind);
    return record;
  },

  async publishContentRecord(
    ...args: Parameters<typeof mock.publishContentRecord>
  ) {
    const record = await contentTransport.publishContentRecord(args[0], args[1]);
    if (!contentTransport.isBackend()) publishContentChanged(record.key, record.kind);
    return record;
  },

  async unpublishContentRecord(
    ...args: Parameters<typeof mock.unpublishContentRecord>
  ) {
    const record = await contentTransport.unpublishContentRecord(args[0], args[1]);
    if (!contentTransport.isBackend()) publishContentChanged(record.key, record.kind);
    return record;
  },

  async scheduleContentRecord(
    ...args: Parameters<typeof mock.scheduleContentRecord>
  ) {
    const record = await contentTransport.scheduleContentRecord(
      args[0],
      args[1],
      args[2],
      args[3],
    );
    if (!contentTransport.isBackend()) publishContentChanged(record.key, record.kind);
    return record;
  },

  async revertContentToVersion(
    ...args: Parameters<typeof mock.revertContentToVersion>
  ) {
    const record = await contentTransport.revertContentToVersion(args[0], args[1]);
    if (!contentTransport.isBackend()) publishContentChanged(record.key, record.kind);
    return record;
  },

  listMediaAssets(params?: Parameters<typeof mediaTransport.listMediaAssets>[0]) {
    return mediaTransport.listMediaAssets(params);
  },

  async createMediaAsset(input: MediaUploadRequest) {
    const asset = await mediaTransport.upload(input);
    if (!mediaTransport.isBackend()) publishContentChanged(asset.id, 'media');
    return asset;
  },

  /** Swaps the bytes behind an existing asset; the id (and every reference) survives. */
  async replaceMediaAsset(id: string, file: File) {
    const asset = await mediaTransport.replace(id, file);
    if (!mediaTransport.isBackend()) publishContentChanged(asset.id, 'media');
    return asset;
  },

  async updateMediaAssetAlt(
    id: string,
    alt: LocalizedString,
    folder?: string,
  ) {
    const asset = await mediaTransport.updateAlt(id, alt, folder);
    if (!mediaTransport.isBackend()) publishContentChanged(asset.id, 'media');
    return asset;
  },

  getMediaAssetUsage(id: string) {
    return mediaTransport.getUsage(id);
  },

  async deleteMediaAsset(id: string) {
    const res = await mediaTransport.delete(id);
    if (!mediaTransport.isBackend()) publishContentChanged(id, 'media');
    return res;
  },

  // ---------------- V10 §6 FACADE AUDIT ------------------------------------

  // Wishlist (§2): the server owns the rows; the store's localStorage mirror
  // stays a UI convenience only. Demo behaviour is unchanged.
  getWishlist: (ownerKey: string) =>
    getApiTransport() === 'http'
      ? wishlistHttp.fetchWishlist(ownerKey)
      : mock.getWishlist(ownerKey),
  toggleWishlist: (ownerKey: string, productId: string, userId?: string) =>
    getApiTransport() === 'http'
      ? wishlistHttp.toggleWishlist(ownerKey, productId)
      : mock.toggleWishlist(ownerKey, productId, userId),
  mergeWishlist: (guestOwnerKey: string, userId: string) =>
    getApiTransport() === 'http'
      ? wishlistHttp.mergeWishlist(guestOwnerKey, userId)
      : mock.mergeWishlist(guestOwnerKey, userId),

  // Account addresses: the orders transport already maps /account/addresses.
  getMyAddresses: () => ordersTransport.getMyAddresses(),

  // Coupon administration reads through the V5 pricing engine.
  adminGetCoupons: () =>
    getApiTransport() === 'http'
      ? pricingTransport
          .listCoupons({ pageSize: 100 })
          .then((page) => page.items.map(toClientCoupon))
      : mock.adminGetCoupons(),

  // Cart coupon validation against the server quote engine; the optional
  // lines let the server derive the eligible subtotal from real cart lines.
  async validateCoupon(
    code: string,
    subtotal: number,
    customerPhone?: string,
    lines?: CartCouponLine[],
  ) {
    if (getApiTransport() !== 'http') {
      void lines;
      return mock.validateCoupon(code, subtotal, customerPhone);
    }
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

  // Cart pre-validation runs on real catalog records in http mode (the demo
  // validator reads an empty IndexedDB there and would flag every line).
  validateCartLines: (lines: Parameters<typeof mock.validateCartLines>[0]) =>
    getApiTransport() === 'http'
      ? catalogHttp.validateCartLinesHttp(lines)
      : mock.validateCartLines(lines),

  // Security audit trail: the server's immutable log is the authority, and the
  // console's entity-type / search filters are served by the server query.
  adminGetAuditLogs: (params?: Parameters<typeof mock.adminGetAuditLogs>[0]) =>
    getApiTransport() === 'http'
      ? auditHttp.fetchAuditLogs(params)
      : mock.adminGetAuditLogs(params),

  // Dashboard stats are composed from authoritative server surfaces (finance
  // reports, catalog, users, orders, audit); fields without a backend source
  // are omitted rather than fabricated (§6).
  adminGetStats: (period?: Parameters<typeof mock.adminGetStats>[0]) =>
    getApiTransport() === 'http'
      ? dashboardHttp.fetchAdminStatsHttp(period)
      : mock.adminGetStats(period),

  // §6: operations with no backend counterpart fail explicitly instead of
  // silently serving IndexedDB demo data. (Review creation/moderation,
  // newsletter, callbacks, back-in-stock and database import are guarded
  // where they were previously declared above.)
  getProductReviews: (...args: Parameters<typeof mock.getProductReviews>) =>
    backendUnsupported('Product reviews', () => mock.getProductReviews(...args)),
  adminGetReviews: (...args: Parameters<typeof mock.adminGetReviews>) =>
    backendUnsupported('Review moderation queue', () => mock.adminGetReviews(...args)),
  adminGetNewsletterSubscribers: (...args: Parameters<typeof mock.adminGetNewsletterSubscribers>) =>
    backendUnsupported('Newsletter subscriber list', () => mock.adminGetNewsletterSubscribers(...args)),
  adminGetCallbacks: (...args: Parameters<typeof mock.adminGetCallbacks>) =>
    backendUnsupported('Callback queue', () => mock.adminGetCallbacks(...args)),
  adminGetBackInStock: (...args: Parameters<typeof mock.adminGetBackInStock>) =>
    backendUnsupported('Back-in-stock list', () => mock.adminGetBackInStock(...args)),
  adminExportDatabase: (...args: Parameters<typeof mock.adminExportDatabase>) =>
    backendUnsupported('Database export', () => mock.adminExportDatabase(...args)),
  adminGlobalSearch: (...args: Parameters<typeof mock.adminGlobalSearch>) =>
    backendUnsupported('Global search', () => mock.adminGlobalSearch(...args)),
  adminGetUserOrderCounts: (...args: Parameters<typeof mock.adminGetUserOrderCounts>) =>
    backendUnsupported('User order counts', () => mock.adminGetUserOrderCounts(...args)),
  adminGetUserOrderStats: (...args: Parameters<typeof mock.adminGetUserOrderStats>) =>
    backendUnsupported('User order stats', () => mock.adminGetUserOrderStats(...args)),
  adminGetOrderProductIds: (...args: Parameters<typeof mock.adminGetOrderProductIds>) =>
    backendUnsupported('Order product ids', () => mock.adminGetOrderProductIds(...args)),
  adminGetCouponUsage: (...args: Parameters<typeof mock.adminGetCouponUsage>) =>
    backendUnsupported('Coupon usage counts', () => mock.adminGetCouponUsage(...args)),
  getPromoRules: (...args: Parameters<typeof mock.getPromoRules>) =>
    backendUnsupported('Promo rules', () => mock.getPromoRules(...args)),
  adminGetDiscounts: (...args: Parameters<typeof mock.adminGetDiscounts>) =>
    backendUnsupported('Discounted products', () => mock.adminGetDiscounts(...args)),
};
