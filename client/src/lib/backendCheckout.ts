import { api } from '../services/apiClient';
import type { CartSyncLine, PlacedOrder } from '../services/http/ordersTransport';
import type { Product } from '../services/types';

/**
 * Backend checkout driver (Backend V6 §11–§17, wired in V7 §01).
 *
 * The storefront form stays exactly as approved; in backend mode its values are
 * replayed against the server's checkout session instead of the demo writer:
 *
 *   1. mirror the local cart into the server cart (by SKU, replace semantics),
 *   2. apply the coupon server-side (the server validates eligibility),
 *   3. open a checkout session and record contact + delivery + payment,
 *   4. quote, then place with an idempotency key.
 *
 * The client never sends a price or total. A 409 CONFIRMATION_REQUIRED from
 * placement is surfaced to the caller unchanged so the UI can show the new
 * server total and resubmit with `confirmed: true` under the same key.
 */
export interface BackendCheckoutInput {
  lines: CartSyncLine[];
  productsById: Record<string, Pick<Product, 'sku' | 'variants'> | undefined>;
  couponCode?: string;
  contact: { name: string; phone: string; email?: string };
  deliveryMethod: string;
  paymentMethod: string;
  address: {
    region: string;
    city: string;
    street?: string;
    building?: string;
    apartment?: string;
    deliveryInstructions?: string;
  } | null;
  customerNote?: string;
  idempotencyKey: string;
  confirmed: boolean;
}

export async function placeBackendOrder(input: BackendCheckoutInput): Promise<PlacedOrder> {
  const commerce = api.commerceApi;

  await commerce.syncCart(input.lines, input.productsById);
  if (input.couponCode) {
    await commerce.setCartCoupon(input.couponCode);
  }

  const contact = {
    contactName: input.contact.name.trim(),
    contactPhone: input.contact.phone.trim(),
    ...(input.contact.email?.trim() ? { contactEmail: input.contact.email.trim() } : {}),
  };

  const session = await commerce.beginCheckout({
    contact: { name: contact.contactName, phone: contact.contactPhone, email: contact.contactEmail ?? null },
  });
  await commerce.updateCheckout(session.id, {
    ...contact,
    deliveryMethod: input.deliveryMethod,
    // BUG-013: the zone selection rides with the method so the server quote
    // charges the same zone tariff the storefront displayed.
    deliveryRegion: input.address?.region ?? null,
    paymentMethod: input.paymentMethod,
  });
  await commerce.quoteCheckout(session.id);

  return commerce.placeOrder(session.id, {
    idempotencyKey: input.idempotencyKey,
    confirmed: input.confirmed,
    customerNote: input.customerNote?.trim() || undefined,
    shippingAddress: input.address
      ? {
          recipientName: input.contact.name.trim(),
          phone: input.contact.phone.trim(),
          country: 'AM',
          region: input.address.region,
          city: input.address.city,
          street: input.address.street || undefined,
          building: input.address.building || undefined,
          apartment: input.address.apartment || undefined,
          deliveryInstructions: input.address.deliveryInstructions || undefined,
        }
      : undefined,
  });
}

/** Server-side money in the CONFIRMATION_REQUIRED details is in minor units. */
export function confirmationTotal(details: unknown): number | null {
  if (!details || typeof details !== 'object') return null;
  const totals = (details as { totals?: { total_minor?: unknown } }).totals;
  const minor = totals?.total_minor;
  return typeof minor === 'number' ? minor / 100 : null;
}
