import { ApiError } from '../types';
import * as mock from '../mockApi';
import type { Address, AddressPayload, Order } from '../types';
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
  addCartItem(input: { sellableType: http.SellableType; sellableId: number | string; quantity: string | number }): Promise<http.BackendCart> {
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
    if (mode() === 'http') return http.beginCheckout(body).then((r) => r.checkout);
    return backendOnly<http.BackendCheckout>('Checkout session');
  },
  updateCheckout(uuid: string, body: Record<string, unknown>): Promise<http.BackendCheckout> {
    if (mode() === 'http') return http.updateCheckout(uuid, body).then((r) => r.checkout);
    return backendOnly<http.BackendCheckout>('Checkout update');
  },
  quoteCheckout(uuid: string): Promise<http.BackendCheckout> {
    if (mode() === 'http') return http.quoteCheckout(uuid).then((r) => r.checkout);
    return backendOnly<http.BackendCheckout>('Checkout quote');
  },
  placeOrder(uuid: string, input: http.PlaceOrderInput): Promise<{ order: Order; replayed: boolean }> {
    if (mode() === 'http') {
      return http.placeOrder(uuid, input).then((r) => ({ order: http.normalizeOrder(r.order), replayed: r.replayed }));
    }
    return backendOnly<{ order: Order; replayed: boolean }>('Order placement');
  },
};
