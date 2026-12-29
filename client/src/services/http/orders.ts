import { buildApiUrl, request } from './client';
import type {
  Address,
  LocalizedString,
  Order,
  OrderItem,
  OrderSource,
  OrderStatus,
  OrderStatusHistoryEntry,
  PaymentMethod,
  PaymentStatus,
  ShippingMethod,
} from '../types';

/**
 * Raw HTTP adapters for the Backend V6 cart / checkout / order domain over
 * `/api/v1` (spec §29–§32).
 *
 * Transport only: every function mirrors the frozen resource contract emitted by
 * the Laravel API Resources (camelCase keys, string ids, ISO-8601 timestamps,
 * money already converted to AMD MAJOR numbers server-side, decimals as numbers).
 * Nothing here recomputes a price, discount, tax or total — the server is the
 * single commercial authority (§03). The {@link normalizeOrder} /
 * {@link normalizeAddress} helpers translate the backend projection into the
 * storefront's existing `Order` / `Address` shapes so the account screens are
 * unchanged; `ordersTransport.ts` decides whether these run against the backend
 * or the IndexedDB demo, so demo data is never blended with real orders (§43).
 */

export type Query = Record<string, string | number | boolean | undefined | null>;
export type SellableType = 'product' | 'variant';

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

// -----------------------------------------------------------------------------
// Backend resource shapes (V6)
// -----------------------------------------------------------------------------

export interface BackendOrderItem {
  id: string;
  sellableType: SellableType | null;
  sellableId: string;
  productId: string | null;
  variantId: string | null;
  sku: string | null;
  variantLabel?: LocalizedString | null;
  name: string | null;
  image: string | null;
  unit: string;
  quantity: number;
  fulfilledQty: number;
  unitPrice: number;
  unitBase: number;
  lineDiscount: number;
  cartAllocation: number;
  lineTotal: number;
  currency: string;
}

export interface BackendOrderAddress {
  id: string;
  kind: string;
  recipientName: string;
  phone: string;
  email: string | null;
  country: string | null;
  region: string;
  city: string;
  street: string | null;
  building: string | null;
  apartment: string | null;
  postalCode: string | null;
  addressLine: string | null;
  deliveryInstructions: string | null;
  deliveryMethod: string | null;
  promisedMode: string | null;
  promisedMinDate: string | null;
  promisedMaxDate: string | null;
}

export interface BackendTimeline {
  id: string;
  kind: string;
  dimension: string | null;
  from: string | null;
  to: string | null;
  reasonCode: string | null;
  note: string | null;
  actorRole: string | null;
  createdAt: string | null;
}

export interface BackendOrder {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  deliveryStatus: string;
  source: string;
  currency: string;
  subtotal: number;
  discount: number;
  tax: number;
  deliveryFee: number;
  total: number;
  couponCode: string | null;
  customerNote: string | null;
  placedAt: string | null;
  version: number;
  createdAt: string | null;
  itemCount?: number | null;
  // Detail channel:
  deliveryMethod?: string | null;
  paymentMethod?: string | null;
  cancelledAt?: string | null;
  updatedAt?: string | null;
  items?: BackendOrderItem[];
  addresses?: BackendOrderAddress[];
  shippingAddress?: BackendOrderAddress | null;
  timeline?: BackendTimeline[];
  userId?: string | null;
}

export interface BackendAddress {
  id: string;
  label: string | null;
  recipientName: string;
  phone: string;
  country: string | null;
  region: string;
  city: string;
  street: string | null;
  building: string | null;
  apartment: string | null;
  postalCode: string | null;
  addressLine: string | null;
  deliveryInstructions: string | null;
  isDefault: boolean;
  version: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface BackendCartItem {
  id: string | null;
  sellableType: string;
  sellableId: string;
  productId: string | null;
  variantId: string | null;
  name: string | null;
  sku: string | null;
  image: string | null;
  quantity: number;
  unitPrice: number | null;
  lineTotal: number | null;
  lineDiscount: number | null;
}

export interface BackendCart {
  id: string;
  status: string;
  currency: string;
  couponCode: string | null;
  items: BackendCartItem[];
  itemCount: number;
  quantity: number;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  issues: unknown[];
  version: number;
  updatedAt: string | null;
}

// -----------------------------------------------------------------------------
// Status vocabulary bridges (backend enums → the frozen storefront unions)
// -----------------------------------------------------------------------------

/**
 * The V6 server owns nine order states (§21); the storefront `OrderStatus`
 * union is narrower. Fold the operational states onto the labels the account
 * UI already renders, so no customer-facing copy changes (§42).
 */
const ORDER_STATUS: Record<string, OrderStatus> = {
  pending: 'new',
  confirmed: 'confirmed',
  processing: 'packed',
  preparing: 'packed',
  ready_for_pickup: 'packed',
  shipped: 'shipped',
  delivered: 'delivered',
  completed: 'delivered',
  cancelled: 'cancelled',
};

const PAYMENT_STATUS: Record<string, PaymentStatus> = {
  unpaid: 'unpaid',
  paid: 'paid',
  partially_refunded: 'refunded',
  refunded: 'refunded',
};

/** Shared by every surface that projects a server order state onto the frozen
 *  storefront vocabulary, so two screens can never label one order differently. */
export function orderStatus(value: string | undefined): OrderStatus {
  return ORDER_STATUS[value ?? ''] ?? 'new';
}

export function paymentStatus(value: string | undefined): PaymentStatus {
  return PAYMENT_STATUS[value ?? ''] ?? 'unpaid';
}

function localized(value: string | null | undefined): LocalizedString {
  const s = value ?? '';
  return { hy: s, ru: s };
}

// -----------------------------------------------------------------------------
// Normalizers → storefront shapes
// -----------------------------------------------------------------------------

export function normalizeOrder(raw: BackendOrder): Order {
  const addr = raw.shippingAddress ?? raw.addresses?.[0] ?? null;
  const items: OrderItem[] = (raw.items ?? []).map((i) => ({
    productId: i.productId ?? i.sellableId,
    variantId: i.variantId ?? undefined,
    variantLabel: i.variantLabel ?? undefined,
    sku: i.sku ?? null,
    image: i.image ?? null,
    name: localized(i.name ?? i.sku),
    price: i.unitPrice,
    qty: i.quantity,
  }));

  const history: OrderStatusHistoryEntry[] = (raw.timeline ?? [])
    .filter((h) => h.kind === 'status')
    .map((h) => ({
      status: orderStatus(h.to ?? undefined),
      changedAt: h.createdAt ?? raw.placedAt ?? raw.createdAt ?? new Date().toISOString(),
      changedByRole: (h.actorRole as OrderStatusHistoryEntry['changedByRole']) ?? 'system',
      note: h.note ?? undefined,
      kind: 'status',
    }));

  return {
    id: raw.orderNumber || raw.id,
    userId: raw.userId ?? undefined,
    items,
    customer: {
      name: addr?.recipientName ?? '',
      phone: addr?.phone ?? '',
      email: addr?.email ?? undefined,
    },
    shipping: {
      region: addr?.region ?? '',
      city: addr?.city ?? '',
      street: addr?.street ?? undefined,
      building: addr?.building ?? undefined,
      apartment: addr?.apartment ?? undefined,
      address: addr?.addressLine ?? [addr?.city, addr?.street, addr?.building].filter(Boolean).join(', '),
      notes: addr?.deliveryInstructions ?? undefined,
      method: (raw.deliveryMethod as ShippingMethod) ?? 'courier',
      cost: raw.deliveryFee ?? 0,
    },
    payment: (raw.paymentMethod as PaymentMethod) ?? 'cash_on_delivery',
    paymentStatus: paymentStatus(raw.paymentStatus),
    subtotal: raw.subtotal,
    discount: raw.discount,
    total: raw.total,
    vatAmount: raw.tax,
    couponCode: raw.couponCode ?? undefined,
    status: orderStatus(raw.status),
    statusHistory: history,
    promisedMode: (addr?.promisedMode as Order['promisedMode']) ?? undefined,
    promisedMinDate: addr?.promisedMinDate ?? undefined,
    promisedMaxDate: addr?.promisedMaxDate ?? undefined,
    note: raw.customerNote ?? undefined,
    createdAt: raw.placedAt ?? raw.createdAt ?? new Date().toISOString(),
    version: raw.version,
  };
}

export function normalizeAddress(raw: BackendAddress, userId = ''): Address {
  return {
    id: raw.id,
    userId,
    label: raw.label ?? 'home',
    recipientName: raw.recipientName,
    phone: raw.phone,
    region: raw.region,
    city: raw.city,
    street: raw.street ?? undefined,
    building: raw.building ?? undefined,
    apartment: raw.apartment ?? undefined,
    address: raw.addressLine ?? [raw.city, raw.street, raw.building].filter(Boolean).join(', '),
    isDefault: raw.isDefault,
    createdAt: raw.createdAt ?? new Date().toISOString(),
  };
}

/** Strip the backend snake→camel for the storefront AddressPayload request body. */
export interface AddressInput {
  label?: string;
  recipientName: string;
  phone: string;
  country?: string;
  region: string;
  city: string;
  street?: string;
  building?: string;
  apartment?: string;
  postalCode?: string;
  addressLine?: string;
  deliveryInstructions?: string;
  isDefault?: boolean;
  version?: number;
}

// -----------------------------------------------------------------------------
// Account order surface (§29 / §30)
// -----------------------------------------------------------------------------

export async function getMyOrders(query: Query = {}): Promise<Paginated<BackendOrder>> {
  return request<Paginated<BackendOrder>>('/account/orders', { query });
}

export async function getMyOrder(id: string | number): Promise<{ order: BackendOrder }> {
  return request<{ order: BackendOrder }>(`/account/orders/${id}`);
}

export async function cancelMyOrder(id: string | number, body: Record<string, unknown>): Promise<{ order: BackendOrder }> {
  return request<{ order: BackendOrder }>(`/account/orders/${id}/cancel`, { method: 'POST', body });
}

export async function trackOrder(orderNumber: string, token: string): Promise<{ order: BackendOrder }> {
  return request<{ order: BackendOrder }>(`/orders/track/${encodeURIComponent(orderNumber)}`, { query: { token } });
}

// -----------------------------------------------------------------------------
// Saved addresses (§10 / §33)
// -----------------------------------------------------------------------------

export async function listAddresses(): Promise<{ items: BackendAddress[] }> {
  return request<{ items: BackendAddress[] }>('/account/addresses');
}

export async function createAddress(input: AddressInput): Promise<{ address: BackendAddress }> {
  return request<{ address: BackendAddress }>('/account/addresses', { method: 'POST', body: input });
}

export async function updateAddress(id: string, input: AddressInput): Promise<{ address: BackendAddress }> {
  return request<{ address: BackendAddress }>(`/account/addresses/${id}`, { method: 'PATCH', body: input });
}

export async function deleteAddress(id: string): Promise<void> {
  await request<void>(`/account/addresses/${id}`, { method: 'DELETE' });
}

export async function setDefaultAddress(id: string): Promise<{ address: BackendAddress }> {
  return request<{ address: BackendAddress }>(`/account/addresses/${id}/default`, { method: 'POST' });
}

// -----------------------------------------------------------------------------
// Server cart (§04–§09) — authoritative availability + quote
// -----------------------------------------------------------------------------

export async function getCart(): Promise<BackendCart> {
  return request<BackendCart>('/cart');
}

/**
 * A cart line is addressed either by the backend sellable identity or by SKU.
 * The storefront catalogue keys products by its own ids, so it adds by SKU; an
 * unknown SKU is a loud 404 from the server, never a silent substitution.
 */
export type CartLineInput =
  | { sellableType: SellableType; sellableId: number | string; quantity: string | number }
  | { sku: string; quantity: string | number };

export async function addCartItem(input: CartLineInput): Promise<BackendCart> {
  return request<BackendCart>('/cart/items', { method: 'POST', body: input });
}

export async function updateCartItem(itemId: number, quantity: string | number): Promise<BackendCart> {
  return request<BackendCart>(`/cart/items/${itemId}`, { method: 'PATCH', body: { quantity } });
}

export async function removeCartItem(itemId: number): Promise<BackendCart> {
  return request<BackendCart>(`/cart/items/${itemId}`, { method: 'DELETE' });
}

export async function clearCart(): Promise<BackendCart> {
  return request<BackendCart>('/cart', { method: 'DELETE' });
}

export async function setCartCoupon(code: string | null): Promise<BackendCart> {
  return request<BackendCart>('/cart/coupon', { method: 'PUT', body: code === null ? { remove: true } : { code } });
}

export async function mergeGuestCart(): Promise<BackendCart> {
  return request<BackendCart>('/cart/merge', { method: 'POST' });
}

// -----------------------------------------------------------------------------
// Checkout lifecycle (§11–§17)
// -----------------------------------------------------------------------------

export interface CheckoutTotals {
  subtotal: number;
  discount: number;
  tax: number;
  deliveryFee: number;
  total: number;
  currency: string;
  pricingRevision: string | null;
}

export interface BackendCheckout {
  id: string;
  status: string;
  currency: string;
  cart?: BackendCart | null;
  contact: { name: string | null; phone: string | null; email: string | null };
  delivery: {
    method: string | null;
    available: boolean;
    reason: string | null;
    courier?: boolean;
    fee: number;
    /** BUG-013: zone the fee was resolved for + its source in the unified tariff model. */
    region?: string | null;
    feeSource?: string | null;
    freeByThreshold?: boolean;
    freeByBenefit?: boolean;
    promisedMode: string;
    promisedMin: string | null;
    promisedMax: string | null;
  };
  payment: { method: string | null; available: boolean; reason: string | null; settlement?: string | null; online: boolean };
  customerAddressId?: string | null;
  address?: BackendAddress | null;
  totals: CheckoutTotals;
  issues: unknown[];
  confirmationRequired?: boolean;
  placedOrderId?: string | null;
  expiresAt?: string | null;
  version?: number;
}

// The checkout session resource is emitted unwrapped (no envelope key).
export async function beginCheckout(body: Record<string, unknown> = {}): Promise<BackendCheckout> {
  return request<BackendCheckout>('/checkout', { method: 'POST', body });
}

export async function updateCheckout(uuid: string, body: Record<string, unknown>): Promise<BackendCheckout> {
  return request<BackendCheckout>(`/checkout/${uuid}`, { method: 'PATCH', body });
}

export async function quoteCheckout(uuid: string): Promise<BackendCheckout> {
  return request<BackendCheckout>(`/checkout/${uuid}/quote`, { method: 'POST' });
}

export interface PlaceOrderInput {
  idempotencyKey: string;
  confirmed: boolean;
  customerNote?: string;
  shippingAddress?: Record<string, unknown>;
  source?: string;
}

export interface PlaceOrderResult {
  order: BackendOrder;
  replayed: boolean;
  /** Guest-only scoped tracking secret; null for an authenticated customer. */
  trackingToken?: string | null;
}

export async function placeOrder(uuid: string, input: PlaceOrderInput): Promise<PlaceOrderResult> {
  return request<PlaceOrderResult>(`/checkout/${uuid}/place`, {
    method: 'POST',
    body: input,
    // Placement must survive slow commits; the server is idempotent on the key.
    timeoutMs: 20_000,
  });
}

// -----------------------------------------------------------------------------
// Admin order console (§29 / §35)
// -----------------------------------------------------------------------------

/**
 * Storefront status → the backend lifecycle verb. The storefront union is
 * narrower than the V6 machine, so each label maps to the canonical backend
 * state the server will validate against its transition table; cancellation is
 * a separate audited verb (reason code + refund obligation), never a PATCH.
 */
export const BACKEND_ORDER_STATUS: Partial<Record<OrderStatus, string>> = {
  new: 'pending',
  confirmed: 'confirmed',
  packed: 'processing',
  shipped: 'shipped',
  delivered: 'delivered',
};

/** Storefront list sort → the server's whitelisted sort keys. */
export function adminOrderSort(sort: string | undefined): string | undefined {
  switch (sort) {
    case 'createdAt_asc':
      return 'oldest';
    case 'total_desc':
    case 'total_asc':
      return 'amount';
    case 'createdAt_desc':
      return 'newest';
    default:
      return undefined;
  }
}

export interface AdminOrderCounters {
  total: number;
  status: Record<string, number>;
  payment: Record<string, number>;
  fulfillment: Record<string, number>;
}

/**
 * One server page of the admin order directory (audit F32). The endpoint
 * paginates for real, so consumers read `page`/`totalPages` from the envelope
 * instead of walking the whole collection through `requestAllPages`.
 */
export async function adminListOrders(query: Query = {}): Promise<Paginated<BackendOrder>> {
  return request<Paginated<BackendOrder>>('/admin/orders', query);
}

/**
 * Cached global status counters (audit F32): one cheap aggregate instead of
 * per-status list probes when no directory filter is active.
 */
export async function adminOrderCounters(): Promise<AdminOrderCounters> {
  const body = await request<{
    total?: number;
    byStatus?: Record<string, number>;
    byPaymentStatus?: Record<string, number>;
    byFulfillmentStatus?: Record<string, number>;
  }>('/admin/orders/counters');
  return {
    total: body.total ?? 0,
    status: body.byStatus ?? {},
    payment: body.byPaymentStatus ?? {},
    fulfillment: body.byFulfillmentStatus ?? {},
  };
}

export async function adminGetOrder(id: string | number): Promise<{ order: BackendOrder }> {
  return request<{ order: BackendOrder }>(`/admin/orders/${encodeURIComponent(String(id))}`);
}

export async function adminTransitionOrder(
  id: string | number,
  body: { to: string; reason?: string; expectedVersion?: number },
): Promise<{ order: BackendOrder }> {
  return request<{ order: BackendOrder }>(`/admin/orders/${encodeURIComponent(String(id))}/status`, { method: 'POST', body });
}

export async function adminCancelOrder(
  id: string | number,
  body: { reasonCode: string; note?: string; expectedVersion?: number },
): Promise<{ order: BackendOrder }> {
  return request<{ order: BackendOrder }>(`/admin/orders/${encodeURIComponent(String(id))}/cancel`, { method: 'POST', body });
}

export async function adminFulfillOrder(
  id: string | number,
  body: { itemIds?: number[]; expectedVersion?: number },
): Promise<{ order: BackendOrder }> {
  return request<{ order: BackendOrder }>(`/admin/orders/${encodeURIComponent(String(id))}/fulfill`, { method: 'POST', body });
}

/** Exposed so the transport can build an absolute export/track URL if needed. */
export function absolutePath(path: string, query?: Query): string {
  return buildApiUrl(path, query);
}

// -----------------------------------------------------------------------------
// Staff manual-order workspace (§35)
// -----------------------------------------------------------------------------

/**
 * The manual-order payload. It is the SAME shape the quote and the commit carry,
 * so a quote and its eventual placement are always validated identically. Money,
 * stock, price and coupon eligibility are never sent as truth — the server
 * re-derives them; only the contact block, the lines and the selections ride.
 */
export interface ManualOrderLineInput {
  productId: string;
  variantId?: string;
  qty: number;
}

export interface ManualOrderInput {
  items: ManualOrderLineInput[];
  customer: { name: string; phone: string; email?: string };
  /** An explicit customer association; never the operator's own identity. */
  customerId?: string;
  source?: OrderSource;
  shipping: { region: string; city: string; address: string; method: ShippingMethod };
  payment: PaymentMethod;
  couponCode?: string;
  internalNote?: string;
}

export interface ManualOrderPlaceInput extends ManualOrderInput {
  session: string;
  expectedQuoteFingerprint: string;
  operationId: string;
}

/**
 * The server's honest quote projection. Money arrives in AMD major units (the
 * resource layer divides the minor integers); the promised delivery window is
 * reported as `unavailable` by CheckoutEngine (§12) and is never fabricated.
 */
export interface ManualOrderQuote {
  session: string;
  fingerprint: string;
  subtotal: number;
  discount: number;
  shippingCost: number;
  total: number;
  vatRate: number;
  vatAmount: number;
  couponCode?: string | null;
  couponRejected: boolean;
  promisedMinDate?: string;
  promisedMaxDate?: string;
  promisedMode?: string;
}

export interface ManualOrderPlaceResult {
  order: BackendOrder;
  replayed: boolean;
  productIds: string[];
}

export async function manualQuoteOrder(input: ManualOrderInput): Promise<ManualOrderQuote> {
  return request<ManualOrderQuote>('/admin/orders/manual/quote', {
    method: 'POST',
    body: input,
    timeoutMs: 20_000,
  });
}

export async function manualPlaceOrder(input: ManualOrderPlaceInput): Promise<ManualOrderPlaceResult> {
  return request<ManualOrderPlaceResult>('/admin/orders/manual', {
    method: 'POST',
    body: input,
    // Placement must survive slow commits; the server is idempotent on operationId.
    timeoutMs: 20_000,
  });
}

/**
 * Phase 03 §8 — the single sales report. The payload is the server's honest
 * projection over authoritative retail records (orders, succeeded payment
 * transactions, executed refunds, frozen `cost_minor` line snapshots); the
 * client never re-derives a figure. `margin.isNetBusinessProfit` is false by
 * contract: expenses and taxes are outside this report's knowledge, and
 * `cost.unknownCostLineCount` counts fulfilled lines whose acquisition cost is
 * unknown — those orders are EXCLUDED from profit rather than costed at zero.
 */
export interface BackendSalesReport {
  range: 'today' | 'week' | 'month' | 'custom';
  from: string;
  to: string;
  currency: string;
  /**
   * Phase 04 §1 — false when the reader lacks the admin-only `reports.profit`
   * capability; the confidential `cost`/`margin` blocks are then STRUCTURALLY
   * ABSENT from the payload (redacted server-side, never zeroed client-side).
   */
  profitVisible: boolean;
  orders: {
    count: number;
    valueMinor: number;
    completedCount: number;
    completedSalesMinor: number;
    cancelledCount: number;
    cancelledValueMinor: number;
  };
  collected: {
    paymentsReceivedMinor: number;
    paymentsCount: number;
    refundsMinor: number;
    refundsCount: number;
    netCollectedMinor: number;
  };
  /** Confidential — present only when `profitVisible` is true. */
  cost?: {
    cogsMinor: number;
    unknownCostLineCount: number;
    unknownCostSalesMinor: number;
  };
  /** Confidential — present only when `profitVisible` is true. */
  margin?: {
    basis: string;
    grossProductProfitMinor: number;
    grossMarginPercent: number | null;
    isNetBusinessProfit: false;
  };
  bestSellers: Array<{
    sku: string;
    name: string;
    unitsSold: number;
    revenueMinor: number;
  }>;
  /** Present only when `granularity=day` was requested — same order population. */
  daily: Array<{ date: string; orders: number; completedSalesMinor: number }> | null;
  generatedAt: string;
}

export async function salesReport(
  params: { range?: 'today' | 'week' | 'month' | 'custom'; from?: string; to?: string; granularity?: 'day' } = {},
): Promise<BackendSalesReport> {
  return request<BackendSalesReport>('/admin/reports/sales', { query: { ...params } });
}
