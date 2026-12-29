import { ApiError } from '../types';
import type { Address, AddressPayload, AdminOrdersParams, Order, OrderStatus, Paginated, Product } from '../types';

/** The catalogue facts a cart line needs to be addressed server-side (public-safe). */
type SkuSource = Pick<Product, 'sku'>
  & Partial<Pick<Product, 'variants'>>
  & { variantId?: string | null };
import * as http from './orders';
import * as commerce from './commerce';

/**
 * HTTP transport for the V6 cart / checkout / order / address domain (§40–§43).
 *
 * Every call goes to `/api/v1` and the backend's authoritative projection is
 * normalized into the storefront `Order` / `Address` shapes UNCHANGED. There is
 * deliberately no fallback — an unreachable server must never silently present
 * stale orders (§43).
 */

/** Map the storefront AddressPayload onto the backend structured address body. */
function toAddressInput(payload: Partial<AddressPayload>): http.AddressInput {
  return {
    label: payload.label,
    recipientName: payload.recipientName ?? '',
    phone: payload.phone ?? '',
    region: payload.region ?? '',
    city: payload.city ?? '',
    street: payload.street,
    building: payload.building,
    apartment: payload.apartment,
    // The demo keeps one flat line; the server stores it as addressLine and can
    // re-derive the rendering, so nothing is lost on the round-trip.
    addressLine: payload.address,
    isDefault: payload.isDefault,
  };
}

export const ordersTransport = {

  // ---- Account order history (§29 / §42) --------------------------------
  async getMyOrders(query: http.Query = {}): Promise<Order[]> {
    const page = await http.getMyOrders(query);
    return page.items.map(http.normalizeOrder);
  },

  async getMyOrder(id: string): Promise<Order> {
    const { order } = await http.getMyOrder(id);
    return http.normalizeOrder(order);
  },

  async cancelMyOrder(id: string, reasonCode = 'customer_request'): Promise<Order> {
    const { order } = await http.cancelMyOrder(id, { reasonCode });
    return http.normalizeOrder(order);
  },

  // Guest tracking needs the scoped access token the current UI does not collect
  // yet; keep the demo lookup and surface the real one only against the backend.
  async trackOrder(orderNumber: string, token: string): Promise<Order> {
    const { order } = await http.trackOrder(orderNumber, token);
    return http.normalizeOrder(order);
  },

  // ---- Saved addresses (§10 / §42) --------------------------------------
  async getMyAddresses(): Promise<Address[]> {
    const { items } = await http.listAddresses();
    return items.map((a) => http.normalizeAddress(a));
  },

  async createAddress(payload: AddressPayload): Promise<Address> {
    const { address } = await http.createAddress(toAddressInput(payload));
    return http.normalizeAddress(address);
  },

  async updateAddress(id: string, payload: Partial<AddressPayload>): Promise<Address> {
    const { address } = await http.updateAddress(id, toAddressInput(payload));
    return http.normalizeAddress(address);
  },

  async deleteAddress(id: string): Promise<void> {
    await http.deleteAddress(id);
  },

  async setDefaultAddress(id: string): Promise<Address> {
    const { address } = await http.setDefaultAddress(id);
    return http.normalizeAddress(address);
  },

  // ---- Server cart (§40) — backend-only; demo keeps its local cartStore ----
  getCart(): Promise<http.BackendCart> {
    return http.getCart();
  },
  addCartItem(input: http.CartLineInput): Promise<http.BackendCart> {
    return http.addCartItem(input);
  },
  updateCartItem(itemId: number, quantity: string | number): Promise<http.BackendCart> {
    return http.updateCartItem(itemId, quantity);
  },
  removeCartItem(itemId: number): Promise<http.BackendCart> {
    return http.removeCartItem(itemId);
  },
  clearCart(): Promise<http.BackendCart> {
    return http.clearCart();
  },
  setCartCoupon(code: string | null): Promise<http.BackendCart> {
    return http.setCartCoupon(code);
  },
  mergeGuestCart(): Promise<http.BackendCart> {
    return http.mergeGuestCart();
  },

  // ---- Checkout session (§41) — backend-only ----------------------------
  beginCheckout(body?: Record<string, unknown>): Promise<http.BackendCheckout> {
    return http.beginCheckout(body);
  },
  updateCheckout(uuid: string, body: Record<string, unknown>): Promise<http.BackendCheckout> {
    return http.updateCheckout(uuid, body);
  },
  quoteCheckout(uuid: string): Promise<http.BackendCheckout> {
    return http.quoteCheckout(uuid);
  },
  placeOrder(uuid: string, input: http.PlaceOrderInput): Promise<PlacedOrder> {
      return http.placeOrder(uuid, input).then((r) => ({
        order: http.normalizeOrder(r.order),
        replayed: r.replayed,
        trackingToken: r.trackingToken ?? null,
      }));
  },

  /**
   * Mirror the local storefront cart into the server cart before checkout. The
   * storefront keys lines by exact sellable identity, so each line is addressed
   * by its resolved SKU. Legacy parent projections fall back to the variant SKU
   * or suffix. The server cart is replaced, not merged, so a retried checkout
   * never doubles quantities. An unknown SKU or a missing product rejects
   * loudly — nothing is silently dropped or substituted.
   */
  async syncCart(
    lines: CartSyncLine[],
    sellablesByKey: Record<string, SkuSource | undefined>,
  ): Promise<http.BackendCart> {
    const payload = lines.map((line) => {
      const key = line.variantId ? `variant:${line.variantId}` : `product:${line.productId}`;
      const sellable = sellablesByKey[key];
      if (!sellable?.sku) {
        throw new ApiError(422, 'CART_LINE_UNRESOLVED', `Cart line ${key} has no catalogue SKU`);
      }
      const exactVariant = Boolean(line.variantId) && sellable.variantId === line.variantId;
      const variant = line.variantId
        ? sellable.variants?.find((v) => v.id === line.variantId)
        : undefined;
      if (line.variantId && !exactVariant && !variant) {
        throw new ApiError(422, 'CART_LINE_UNRESOLVED', `Variant ${line.variantId} is not part of ${sellable.sku}`);
      }
      const sku = exactVariant
        ? sellable.sku
        : variant?.sku ?? `${sellable.sku}${variant?.skuSuffix ?? ''}`;
      return { sku, quantity: line.qty };
    });
    let cart = await http.clearCart();
    for (const line of payload) {
      cart = await http.addCartItem(line);
    }
    return cart;
  },

  // ---- Admin order console (§35) — backend projection, no demo blending --
  async adminGetOrders(params: AdminOrdersParams = {}): Promise<Paginated<Order>> {
    // `returned` is not an order status on the server — returns live in the RMA
    // domain and `/admin/orders` rejects the filter with a 422. Project the
    // orders that actually carry return requests instead of sending it.
    if (params.status === 'returned') {
      return adminGetReturnedOrders(params);
    }
    const page = await http.adminListOrders({
      q: params.q || undefined,
      status: params.status ? http.BACKEND_ORDER_STATUS[params.status] ?? params.status : undefined,
      paymentMethod: params.payment,
      paymentStatus: params.paymentStatus,
      from: params.from,
      to: params.to,
      sort: http.adminOrderSort(params.sort),
      page: params.page,
      pageSize: params.pageSize,
    });
    let items = page.items.map(http.normalizeOrder);
    // Promise-window filters are not server facets yet; narrow the returned page
    // deterministically rather than pretending the server applied them.
    if (params.lateOnly || params.atRiskOnly) {
      const today = new Date().toISOString().slice(0, 10);
      const soon = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
      items = items.filter((o) => {
        if (!o.promisedMaxDate || ['delivered', 'cancelled', 'returned'].includes(o.status)) return false;
        return params.lateOnly ? o.promisedMaxDate < today : o.promisedMaxDate <= soon;
      });
    }
    return { items, page: page.page, pageSize: page.pageSize, total: page.total, totalPages: page.totalPages };
  },

  async adminGetOrder(id: string): Promise<Order> {
    const { order } = await http.adminGetOrder(id);
    return http.normalizeOrder(order);
  },

  /**
   * Raw backend projection, bypassing {@link http.normalizeOrder}. The storefront
   * shape deliberately collapses lines to `{productId, name, price, qty}`, which
   * drops the `order_items.id` the RMA contract is keyed on and replaces the
   * numeric order id with the display number that the `?orderId=` list filters
   * cannot match (`AdminReturnController`/`AdminPaymentController` cast it to int).
   * Screens that address the server's own rows read this instead of guessing.
   */
  rawAdminOrder(id: string): Promise<http.BackendOrder> {
    return http.adminGetOrder(id).then((r) => r.order);
  },

  /**
   * Raw order *list*, same reason as {@link rawAdminOrder}: the §3 chat order link
   * stores the server's numeric order id, while `adminGetOrders` hands the screens
   * the display number. Search still runs server-side (`q` matches order number and
   * the recipient's name, phone or email), so the picker never invents candidates.
   */
  rawAdminListOrders(params: AdminOrdersParams = {}): Promise<http.Paginated<http.BackendOrder>> {
      return http.adminListOrders({
        q: params.q || undefined,
        status: params.status ? http.BACKEND_ORDER_STATUS[params.status] ?? params.status : undefined,
        page: params.page,
        pageSize: params.pageSize,
      });
  },

  /**
   * Cached global status counters (audit F32). Valid only while the directory
   * carries no filters; a filtered console still needs per-status probes.
   */
  adminOrderCounters(): Promise<http.AdminOrderCounters> {
    return http.adminOrderCounters();
  },

  /**
   * Storefront status change → backend verb. `cancelled` runs the audited cancel
   * Action (restock, coupon release, refund obligation); `returned` belongs to
   * the return engine and is refused here instead of being faked as a status.
   */
  async adminUpdateOrderStatus(
    id: string,
    status: OrderStatus,
    note?: string,
    options?: { expectedVersion?: number; reason?: string },
  ): Promise<Order> {
    if (status === 'cancelled') {
      return this.adminCancelOrder(id, { reason: options?.reason ?? note ?? 'staff_cancel', expectedVersion: options?.expectedVersion });
    }
    const to = http.BACKEND_ORDER_STATUS[status];
    if (!to) {
      throw new ApiError(422, 'TRANSITION_NOT_SUPPORTED', `Status "${status}" is managed by the returns workflow`);
    }
    const { order } = await http.adminTransitionOrder(id, {
      to,
      reason: options?.reason ?? note,
      expectedVersion: options?.expectedVersion,
    });
    return http.normalizeOrder(order);
  },

  async adminCancelOrder(id: string, options: { reason: string; expectedVersion?: number }): Promise<Order> {
    const reasonCode = /^[a-z0-9_]{2,64}$/.test(options.reason) ? options.reason : 'staff_cancel';
    const { order } = await http.adminCancelOrder(id, {
      reasonCode,
      note: reasonCode === options.reason ? undefined : options.reason,
      expectedVersion: options.expectedVersion,
    });
    return http.normalizeOrder(order);
  },

  async adminFulfillOrder(id: string, expectedVersion?: number): Promise<Order> {
    const { order } = await http.adminFulfillOrder(id, { expectedVersion });
    return http.normalizeOrder(order);
  },

  // Phase 03 §8 — the single sales report is the server's projection; the
  // transport passes it through untouched (no client-side money math).
  adminSalesReport(
    params: { range?: 'today' | 'week' | 'month' | 'custom'; from?: string; to?: string } = {},
  ): Promise<http.BackendSalesReport> {
    return http.salesReport(params);
  },
};

/**
 * The order console's "Returned" tab. The server keeps returns in the RMA
 * domain (`/admin/returns`) and `/admin/orders` rejects `status=returned`
 * with a 422, so the tab is projected from the return directory instead: each
 * referenced order id is resolved through the regular order reader and the
 * console's q / date narrowing is applied client-side. An order appears only
 * when a real ReturnRequest references it — nothing is invented, and the row
 * keeps its true lifecycle status.
 */
async function adminGetReturnedOrders(params: AdminOrdersParams = {}): Promise<Paginated<Order>> {
  const orderIds = new Set<number>();
  for (let page = 1; page <= 10; page += 1) {
    const res = await commerce.adminListReturns({ page, pageSize: 100 });
    for (const row of res.items) {
      const id = Number(row.orderId);
      if (Number.isInteger(id) && id > 0) orderIds.add(id);
    }
    if (res.items.length === 0 || page >= res.totalPages) break;
  }

  const orders: Order[] = [];
  for (const id of orderIds) {
    const { order } = await http.adminGetOrder(id);
    orders.push(http.normalizeOrder(order));
  }

  const q = (params.q ?? '').trim().toLowerCase();
  const items = orders.filter((o) => {
    if (q) {
      const haystack = `${o.id} ${o.customer.name} ${o.customer.phone} ${o.customer.email ?? ''}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    if (params.from && o.createdAt.slice(0, 10) < params.from) return false;
    if (params.to && o.createdAt.slice(0, 10) > params.to) return false;
    return true;
  });

  // Newest first, matching the console's default sort.
  items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const pageSize = params.pageSize && params.pageSize > 0 ? params.pageSize : Math.max(items.length, 1);
  const page = params.page && params.page > 0 ? params.page : 1;
  const start = (page - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    page,
    pageSize,
    total: items.length,
    totalPages: Math.max(1, Math.ceil(items.length / pageSize)),
  };
}

export type PlacedOrder = { order: Order; replayed: boolean; trackingToken: string | null };
export type CartSyncLine = { productId: string; variantId?: string; qty: number };
