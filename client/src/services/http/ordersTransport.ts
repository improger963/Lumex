import { ApiError } from '../types';
import * as mock from '../mockApi';
import type { Address, AddressPayload, AdminOrdersParams, Order, OrderStatus, Paginated, Product } from '../types';

/** The catalogue facts a cart line needs to be addressed server-side (public-safe). */
type SkuSource = Pick<Product, 'sku' | 'variants'>;
import * as http from './orders';
import { getApiTransport } from './client';

/**
 * Transport selector for the V6 cart / checkout / order / address domain (§40–§43).
 *
 * Two explicit modes, never blended:
 *
 * - `VITE_API_TRANSPORT=mock` (default): the account screens keep reading the
 *   IndexedDB demo exactly as before, so nothing about the offline demo changes.
 *
 * - `VITE_API_TRANSPORT=http`: every call goes to `/api/v1` and the backend's
 *   authoritative projection is normalized into the storefront `Order` / `Address`
 *   shapes UNCHANGED. There is deliberately no fallback to mock on failure — an
 *   unreachable server must never silently present demo orders (§43). Backend-only
 *   primitives with no demo counterpart (server cart, checkout session, live
 *   placement) reject loudly via {@link backendOnly} in demo mode rather than
 *   fabricating a quote or an order.
 */

type Mode = 'mock' | 'http';

function mode(): Mode {
  return getApiTransport() === 'http' ? 'http' : 'mock';
}

function backendOnly<T>(what: string): Promise<T> {
  return Promise.reject(
    new ApiError(
      mode() === 'http' ? 500 : 501,
      'NOT_IMPLEMENTED',
      mode() === 'http'
        ? `${what} reached the backend unexpectedly`
        : `${what} requires VITE_API_TRANSPORT=http`,
    ),
  );
}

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
  isBackend(): boolean {
    return mode() === 'http';
  },

  // ---- Account order history (§29 / §42) --------------------------------
  async getMyOrders(query: http.Query = {}): Promise<Order[]> {
    if (mode() !== 'http') return mock.getMyOrders();
    const page = await http.getMyOrders(query);
    return page.items.map(http.normalizeOrder);
  },

  async getMyOrder(id: string): Promise<Order> {
    if (mode() !== 'http') return mock.getMyOrder(id);
    const { order } = await http.getMyOrder(id);
    return http.normalizeOrder(order);
  },

  async cancelMyOrder(id: string, reasonCode = 'customer_request'): Promise<Order> {
    if (mode() !== 'http') return mock.cancelMyOrder(id);
    const { order } = await http.cancelMyOrder(id, { reasonCode });
    return http.normalizeOrder(order);
  },

  // Guest tracking needs the scoped access token the current UI does not collect
  // yet; keep the demo lookup and surface the real one only against the backend.
  async trackOrder(orderNumber: string, token: string): Promise<Order> {
    if (mode() !== 'http') return mock.getOrder(orderNumber, token);
    const { order } = await http.trackOrder(orderNumber, token);
    return http.normalizeOrder(order);
  },

  // ---- Saved addresses (§10 / §42) --------------------------------------
  async getMyAddresses(): Promise<Address[]> {
    if (mode() !== 'http') return mock.getMyAddresses();
    const { items } = await http.listAddresses();
    return items.map((a) => http.normalizeAddress(a));
  },

  async createAddress(payload: AddressPayload): Promise<Address> {
    if (mode() !== 'http') return mock.createAddress(payload);
    const { address } = await http.createAddress(toAddressInput(payload));
    return http.normalizeAddress(address);
  },

  async updateAddress(id: string, payload: Partial<AddressPayload>): Promise<Address> {
    if (mode() !== 'http') return mock.updateAddress(id, payload);
    const { address } = await http.updateAddress(id, toAddressInput(payload));
    return http.normalizeAddress(address);
  },

  async deleteAddress(id: string): Promise<void> {
    if (mode() !== 'http') return mock.deleteAddress(id);
    await http.deleteAddress(id);
  },

  async setDefaultAddress(id: string): Promise<Address> {
    if (mode() !== 'http') return mock.setDefaultAddress(id);
    const { address } = await http.setDefaultAddress(id);
    return http.normalizeAddress(address);
  },

  // ---- Server cart (§40) — backend-only; demo keeps its local cartStore ----
  getCart(): Promise<http.BackendCart> {
    if (mode() === 'http') return http.getCart();
    return backendOnly<http.BackendCart>('Server-authoritative cart');
  },
  addCartItem(input: http.CartLineInput): Promise<http.BackendCart> {
    if (mode() === 'http') return http.addCartItem(input);
    return backendOnly<http.BackendCart>('Server cart add');
  },
  updateCartItem(itemId: number, quantity: string | number): Promise<http.BackendCart> {
    if (mode() === 'http') return http.updateCartItem(itemId, quantity);
    return backendOnly<http.BackendCart>('Server cart update');
  },
  removeCartItem(itemId: number): Promise<http.BackendCart> {
    if (mode() === 'http') return http.removeCartItem(itemId);
    return backendOnly<http.BackendCart>('Server cart remove');
  },
  clearCart(): Promise<http.BackendCart> {
    if (mode() === 'http') return http.clearCart();
    return backendOnly<http.BackendCart>('Server cart clear');
  },
  setCartCoupon(code: string | null): Promise<http.BackendCart> {
    if (mode() === 'http') return http.setCartCoupon(code);
    return backendOnly<http.BackendCart>('Server cart coupon');
  },
  mergeGuestCart(): Promise<http.BackendCart> {
    if (mode() === 'http') return http.mergeGuestCart();
    return backendOnly<http.BackendCart>('Guest cart merge');
  },

  // ---- Checkout session (§41) — backend-only ----------------------------
  beginCheckout(body?: Record<string, unknown>): Promise<http.BackendCheckout> {
    if (mode() === 'http') return http.beginCheckout(body);
    return backendOnly<http.BackendCheckout>('Checkout session');
  },
  updateCheckout(uuid: string, body: Record<string, unknown>): Promise<http.BackendCheckout> {
    if (mode() === 'http') return http.updateCheckout(uuid, body);
    return backendOnly<http.BackendCheckout>('Checkout update');
  },
  quoteCheckout(uuid: string): Promise<http.BackendCheckout> {
    if (mode() === 'http') return http.quoteCheckout(uuid);
    return backendOnly<http.BackendCheckout>('Checkout quote');
  },
  placeOrder(uuid: string, input: http.PlaceOrderInput): Promise<PlacedOrder> {
    if (mode() === 'http') {
      return http.placeOrder(uuid, input).then((r) => ({
        order: http.normalizeOrder(r.order),
        replayed: r.replayed,
        trackingToken: r.trackingToken ?? null,
      }));
    }
    return backendOnly<PlacedOrder>('Order placement');
  },

  /**
   * Mirror the local storefront cart into the server cart before checkout. The
   * storefront keys lines by its own catalogue ids, so each line is addressed by
   * SKU (variant SKU = product SKU + suffix). The server cart is replaced, not
   * merged, so a retried checkout never doubles quantities. An unknown SKU or a
   * missing product rejects loudly — nothing is silently dropped or substituted.
   */
  async syncCart(lines: CartSyncLine[], productsById: Record<string, SkuSource | undefined>): Promise<http.BackendCart> {
    if (mode() !== 'http') return backendOnly<http.BackendCart>('Server cart sync');
    const payload = lines.map((line) => {
      const product = productsById[line.productId];
      if (!product?.sku) {
        throw new ApiError(422, 'CART_LINE_UNRESOLVED', `Cart line ${line.productId} has no catalogue SKU`);
      }
      const variant = line.variantId ? product.variants?.find((v) => v.id === line.variantId) : undefined;
      if (line.variantId && !variant) {
        throw new ApiError(422, 'CART_LINE_UNRESOLVED', `Variant ${line.variantId} is not part of ${product.sku}`);
      }
      return { sku: `${product.sku}${variant?.skuSuffix ?? ''}`, quantity: line.qty };
    });
    let cart = await http.clearCart();
    for (const line of payload) {
      cart = await http.addCartItem(line);
    }
    return cart;
  },

  // ---- Admin order console (§35) — backend projection, no demo blending --
  async adminGetOrders(params: AdminOrdersParams = {}): Promise<Paginated<Order>> {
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
    if (mode() === 'http') return http.adminGetOrder(id).then((r) => r.order);
    return backendOnly<http.BackendOrder>('Raw backend order projection');
  },

  /**
   * Raw order *list*, same reason as {@link rawAdminOrder}: the §3 chat order link
   * stores the server's numeric order id, while `adminGetOrders` hands the screens
   * the display number. Search still runs server-side (`q` matches order number and
   * the recipient's name, phone or email), so the picker never invents candidates.
   */
  rawAdminListOrders(params: AdminOrdersParams = {}): Promise<http.Paginated<http.BackendOrder>> {
    if (mode() === 'http') {
      return http.adminListOrders({
        q: params.q || undefined,
        status: params.status ? http.BACKEND_ORDER_STATUS[params.status] ?? params.status : undefined,
        page: params.page,
        pageSize: params.pageSize,
      });
    }
    return backendOnly<http.Paginated<http.BackendOrder>>('Raw backend order list');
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
};

export type PlacedOrder = { order: Order; replayed: boolean; trackingToken: string | null };
export type CartSyncLine = { productId: string; variantId?: string; qty: number };
