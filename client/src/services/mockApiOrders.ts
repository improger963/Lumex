/**
 * Staff order workspace: quote + commit.
 *
 * Uses the same pricing, coupon, shipping, VAT, finance-snapshot and delivery
 * promise helpers as public `createOrder` so a staff quote and the customer
 * storefront always agree. The commit path is scoped to the acting staff
 * member, never borrows the operator's own user/visitor id as customer
 * identity, and only writes after the quote fingerprint is revalidated inside
 * the same transaction.
 */
import { calculateShippingCost, computeCouponDiscount, computeIncludedVat, resolveProductPricing } from '../lib/pricing';
import type { WholesaleTierInput } from '../lib/pricing';
import { pricingGroupFromRecord } from './mockApiCustomers';
import {
  estimateCartDelivery,
  formatPromiseRangeNeutral,
  resolveShippingMethodConfig,
} from '../lib/delivery';
import { computeOrderFinanceSnapshot, resolveFinanceSettings } from '../lib/finance';
import { sanitizePlainText } from '../lib/notifications';
import { canonicalFingerprint } from '../lib/operationIdentity';
import { useAuthStore } from '../store/authStore';
import { getDb } from './db';
import {
  buildStockMovementEntry,
  nextVersion,
  normalizePhoneDigits,
  requireAuthorizedSession,
  redactOrderForRole,
  simulateNetwork,
} from './mockApiCore';
import { runOperation, validate, identifier, positiveQuantity, text } from './operationCore';
import {
  ApiError,
  type Coupon,
  type CustomerRecord,
  type Order,
  type OrderItem,
  type OrderSource,
  type OrderStatusHistoryEntry,
  type PaymentMethod,
  type Product,
  type ShippingMethod,
  type StoreSettings,
} from './types';
import { z } from 'zod';

const ORDER_SOURCES: OrderSource[] = [
  'website', 'telephone', 'whatsapp', 'viber', 'telegram', 'instagram', 'facebook', 'in_store', 'other',
];

const quoteLineSchema = z.object({
  productId: identifier,
  variantId: identifier.optional(),
  qty: positiveQuantity,
}).strict();

const quotePayloadSchema = z.object({
  items: z.array(quoteLineSchema).min(1).max(200),
  customer: z.object({
    name: text(120).refine((v) => v.trim().length >= 2),
    phone: text(40).refine((v) => normalizePhoneDigits(v).length >= 6),
    email: z.string().email().max(160).optional().or(z.literal('')),
  }).strict(),
  customerId: identifier.optional(),
  source: z.enum(ORDER_SOURCES as [OrderSource, ...OrderSource[]]),
  shipping: z.object({
    region: identifier,
    city: text(100),
    street: text(200).optional(),
    building: text(60).optional(),
    apartment: text(60).optional(),
    address: text(300),
    notes: text(500).optional(),
    method: z.enum(['yerevan_courier', 'regions_courier', 'pickup'] as [ShippingMethod, ...ShippingMethod[]]),
  }).strict(),
  payment: z.enum(['cash_on_delivery', 'card_on_delivery', 'bank_transfer'] as [PaymentMethod, ...PaymentMethod[]]),
  couponCode: z.string().trim().max(60).optional(),
  internalNote: text(1000).optional(),
  note: text(1000).optional(),
}).strict();

export type AdminQuoteInput = z.infer<typeof quotePayloadSchema>;
export type AdminQuote = {
  fingerprint: string;
  items: OrderItem[];
  subtotal: number;
  discount: number;
  shippingCost: number;
  total: number;
  vatRate: number;
  vatAmount: number;
  couponCode?: string;
  couponRejected: boolean;
  promisedMinDate?: string;
  promisedMaxDate?: string;
  promisedMode?: string;
};

async function loadSettings(db: Awaited<ReturnType<typeof getDb>>): Promise<StoreSettings> {
  const stored = await db.get('settings', 'default');
  if (stored) {
    const { id: _ignored, ...rest } = stored;
    return { ...rest, defaultMarkupPercent: rest.defaultMarkupPercent ?? 50 };
  }
  const { buildDefaultStoreSettings } = await import('./seed');
  return buildDefaultStoreSettings();
}

/**
 * Build the pricing-engine tier from a linked CustomerRecord. Returns
 * `undefined` when the record is missing or not wholesale/vip-tagged so manual
 * quotes price at base, matching the storefront for the same customer.
 */
async function buildCustomerTier(
  record: CustomerRecord | undefined,
  settings: StoreSettings,
): Promise<WholesaleTierInput | undefined> {
  const group = pricingGroupFromRecord(record);
  if (!group) return undefined;
  return {
    group,
    wholesalePercent: settings.wholesaleDiscountPercent,
    vipPercent: settings.vipDiscountPercent,
    volumeTiers: settings.volumeTiers,
  };
}

/**
 * Computes the quote from live product/coupon/settings state. Does not write.
 * Callers pass an already-open transaction so quote revalidation and commit
 * happen under the same lock.
 */
async function computeQuote(
  tx: {
    objectStore: <K extends 'products' | 'coupons' | 'orders' | 'settings' | 'promoRules'>(name: K) => {
      get: (key: string) => Promise<unknown>;
      getAll: () => Promise<unknown[]>;
      index: (name: string) => { get: (key: string) => Promise<unknown> };
    };
  },
  payload: AdminQuoteInput,
  settings: StoreSettings,
  promoRules: { productId: string; discount: unknown; active: boolean; startsAt?: string; expiresAt?: string }[],
  nowMs: number,
  tier?: WholesaleTierInput,
): Promise<AdminQuote & { _working: Map<string, Product>; _original: Map<string, Product>; _couponToIncrement: Coupon | null; _promise: ReturnType<typeof estimateCartDelivery>; _wholesale?: { group: 'wholesale' | 'vip'; percent: number; mode?: 'percent' | 'volume' | 'override' | 'mixed' } }> {
  // Aggregate duplicate product+variant lines the same way storefront does.
  const aggregated = new Map<string, { productId: string; variantId?: string; qty: number }>();
  for (const line of payload.items) {
    const key = `${line.productId}::${line.variantId ?? ''}`;
    const prev = aggregated.get(key);
    aggregated.set(key, { productId: line.productId, variantId: line.variantId, qty: (prev?.qty ?? 0) + line.qty });
  }

  const original = new Map<string, Product>();
  const working = new Map<string, Product>();
  const items: OrderItem[] = [];
  // Run D: capture which pricing path(s) fired for the committed snapshot hint.
  const wholesaleModes = new Set<'percent' | 'volume' | 'override'>();

  for (const line of aggregated.values()) {
    let prod = working.get(line.productId);
    if (!prod) {
      const fetched = (await tx.objectStore('products').get(line.productId)) as Product | undefined;
      if (!fetched || !fetched.active || fetched.availabilityType === 'discontinued') {
        throw new ApiError(400, 'PRODUCT_UNAVAILABLE', `Product ${line.productId} is unavailable`);
      }
      original.set(line.productId, fetched);
      prod = { ...fetched, variants: fetched.variants?.map((v) => ({ ...v })) };
      working.set(line.productId, prod);
    }
    const variant = line.variantId ? prod.variants?.find((v) => v.id === line.variantId) : undefined;
    if (line.variantId && prod.variants && prod.variants.length > 0 && !variant) {
      throw new ApiError(400, 'PRODUCT_UNAVAILABLE', `Variant ${line.variantId} is unavailable`);
    }
    // Simulate the deduction so the total reflects the same policy as createOrder.
    if (variant && typeof variant.stock === 'number') {
      const allowOnOrder = settings.delivery?.allowOnOrderPurchases ?? true;
      if (variant.stock < line.qty && !allowOnOrder) {
        throw new ApiError(409, 'OUT_OF_STOCK', `Insufficient variant stock for ${prod.sku}`);
      }
      const fromStock = Math.min(variant.stock, line.qty);
      variant.stock -= fromStock;
      prod.stock = Math.max(0, prod.stock - fromStock);
    } else {
      const allowOnOrder = settings.delivery?.allowOnOrderPurchases ?? true;
      if (prod.stock < line.qty && !allowOnOrder) {
        throw new ApiError(409, 'OUT_OF_STOCK', `Insufficient stock for ${prod.sku}`);
      }
      const fromStock = Math.min(prod.stock, line.qty);
      prod.stock = Math.max(0, prod.stock - fromStock);
    }
    const resolvedProduct = resolveProductPricing(original.get(line.productId)!, nowMs, promoRules as never, tier ? { ...tier, qty: line.qty } : undefined);
    if (resolvedProduct.wholesaleApplied?.mode) {
      wholesaleModes.add(resolvedProduct.wholesaleApplied.mode);
    }
    const unitPrice = Math.max(10, resolvedProduct.price + (variant?.priceDelta ?? 0));
    items.push({
      productId: prod.id,
      ...(variant ? { variantId: variant.id, variantLabel: variant.label } : {}),
      name: prod.name,
      price: unitPrice,
      qty: line.qty,
      ...(typeof prod.cost === 'number' && Number.isFinite(prod.cost) ? { cost: Math.round(prod.cost) } : {}),
    });
  }

  const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0);
  const { cost: shippingCost } = calculateShippingCost({
    method: payload.shipping.method,
    regionId: payload.shipping.region,
    subtotal,
    settings,
  });
  let discount = 0;
  let appliedCoupon: string | undefined;
  let couponRejected = false;
  let couponToIncrement: Coupon | null = null;
  if (payload.couponCode?.trim()) {
    const code = sanitizePlainText(payload.couponCode, 60).toUpperCase();
    const coupon = (await tx.objectStore('coupons').index('by-code').get(code)) as Coupon | undefined;
    let userUsedCount = 0;
    if (coupon?.perUserLimit && coupon.perUserLimit > 0) {
      const allOrders = (await tx.objectStore('orders').getAll()) as Order[];
      const phoneDigits = normalizePhoneDigits(payload.customer.phone);
      userUsedCount = allOrders.filter((o) =>
        o.status !== 'cancelled' && o.status !== 'returned'
        && o.couponCode?.toUpperCase() === code
        && normalizePhoneDigits(o.customer.phone) === phoneDigits,
      ).length;
    }
    const couponEval = computeCouponDiscount(coupon ? { ...coupon, userUsedCount } : null, subtotal, nowMs);
    if (coupon && couponEval.valid) {
      discount = couponEval.discount;
      appliedCoupon = code;
      couponToIncrement = { ...coupon, usedCount: (coupon.usedCount ?? 0) + 1, version: nextVersion(coupon.version) };
    } else {
      // Staff flow rejects invalid coupons explicitly rather than silently
      // accepting a higher total, per the plan.
      couponRejected = true;
      throw new ApiError(400, 'COUPON_INVALID', `Coupon ${code} cannot be applied`, { reason: couponEval.reason });
    }
  }
  const total = Math.max(0, subtotal - discount + shippingCost);
  const vatRate = settings.vatRate ?? 20;
  const vatAmount = computeIncludedVat(total, vatRate);
  const shippingMethodCfg = settings.shippingMethods?.find((m) => m.id === payload.shipping.method);
  const promise = estimateCartDelivery(
    items.map((item) => ({ product: original.get(item.productId) ?? ({ stock: item.qty } as Product), quantity: item.qty })),
    resolveShippingMethodConfig(shippingMethodCfg ?? payload.shipping.method, settings),
    payload.shipping.region,
    new Date(nowMs),
    settings,
  );
  const finance = resolveFinanceSettings(settings);
  const appliedPercent =
    tier?.group === 'wholesale'
      ? settings.wholesaleDiscountPercent
      : tier?.group === 'vip'
        ? settings.vipDiscountPercent
        : undefined;
  const wholesaleMode: 'percent' | 'volume' | 'override' | 'mixed' | undefined =
    wholesaleModes.size === 0
      ? undefined
      : wholesaleModes.size === 1
        ? Array.from(wholesaleModes)[0]
        : 'mixed';
  const wholesaleApplied =
    tier?.group && wholesaleMode
      ? {
          group: tier.group,
          percent:
            typeof appliedPercent === 'number' &&
            Number.isInteger(appliedPercent) &&
            appliedPercent >= 1 &&
            appliedPercent <= 100
              ? appliedPercent
              : 0,
          mode: wholesaleMode,
        }
      : undefined;
  const financeSnapshot = computeOrderFinanceSnapshot({
    items, total, shippingMethod: payload.shipping.method, payment: payload.payment, vatAmount, finance, nowMs,
    wholesale: wholesaleApplied,
  });
  void financeSnapshot; // fingerprint only covers user-visible quote below.
  const fingerprint = canonicalFingerprint({
    items: items.map((i) => ({ productId: i.productId, variantId: i.variantId, price: i.price, qty: i.qty })),
    subtotal, discount, shippingCost, total, vatRate, vatAmount, appliedCoupon, couponRejected,
    promised: promise ? [promise.minDate, promise.maxDate, promise.mode] : null,
  });
  return {
    fingerprint, items, subtotal, discount, shippingCost, total, vatRate, vatAmount,
    couponCode: appliedCoupon, couponRejected,
    promisedMinDate: promise?.minDate, promisedMaxDate: promise?.maxDate, promisedMode: promise?.mode,
    _working: working, _original: original, _couponToIncrement: couponToIncrement, _promise: promise,
    _wholesale: wholesaleApplied,
  };
}

export async function adminQuoteOrder(payload: unknown): Promise<AdminQuote> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin', 'manager']);
  const input = validate(quotePayloadSchema, payload) as AdminQuoteInput;
  const db = await getDb();
  const settings = await loadSettings(db);
  const promoRules = (await db.getAll('promoRules')) as never[];
  // Manual orders take the tier from the linked CustomerRecord, never the
  // acting staff member's identity.
  const quoteRecord = input.customerId
    ? ((await db.get('customers', input.customerId)) as CustomerRecord | undefined)
    : undefined;
  const tier = await buildCustomerTier(quoteRecord, settings);
  const tx = db.transaction(['products', 'coupons', 'orders', 'settings', 'promoRules'], 'readonly');
  try {
    const quote = await computeQuote(tx as never, input, settings, promoRules as never, Date.now(), tier);
    await tx.done;
    const { _working: _w, _original: _o, _couponToIncrement: _c, _promise: _p, _wholesale: _ws, ...publicQuote } = quote;
    return publicQuote;
  } catch (error) {
    try { tx.abort(); } catch { /* ignore */ }
    throw error;
  }
}

const createInputSchema = quotePayloadSchema.extend({
  operationId: z.string().regex(/^[a-zA-Z0-9_-]{8,100}$/),
  expectedQuoteFingerprint: z.string().min(16),
}).strict();

export type AdminCreateOrderInput = z.infer<typeof createInputSchema>;

export async function adminCreateOrder(rawInput: unknown): Promise<{ value: Order; replayed: boolean; productIds: string[] }> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const input = validate(createInputSchema, rawInput) as AdminCreateOrderInput;
  const settings = await loadSettings(db);
  // Never inherit the operator's identity: staff actor is recorded separately
  // and customer association is explicit only.
  const payload: AdminQuoteInput = {
    items: input.items,
    customer: input.customer,
    customerId: input.customerId,
    source: input.source,
    shipping: input.shipping,
    payment: input.payment,
    couponCode: input.couponCode,
    internalNote: input.internalNote,
    note: input.note,
  };
  return runOperation<Order>(
    db,
    user,
    'manual_order',
    { operationId: input.operationId },
    { ...payload, expectedQuoteFingerprint: input.expectedQuoteFingerprint },
    async (tx, nowIso) => {
      const nowMs = Date.parse(nowIso);
      const promoRules = (await tx.objectStore('promoRules').getAll()) as never[];
      // Re-read the linked customer's group inside the same lock so the
      // committed tier always matches the quote the staff member reviewed.
      const commitRecord = payload.customerId
        ? ((await tx.objectStore('customers').get(payload.customerId)) as CustomerRecord | undefined)
        : undefined;
      const tier = await buildCustomerTier(commitRecord, settings);
      const quote = await computeQuote(tx as never, payload, settings, promoRules as never, nowMs, tier);
      if (quote.fingerprint !== input.expectedQuoteFingerprint) {
        throw new ApiError(409, 'QUOTE_STALE', 'Quote changed, please review before committing', {
          quote: {
            fingerprint: quote.fingerprint, items: quote.items, subtotal: quote.subtotal,
            discount: quote.discount, shippingCost: quote.shippingCost, total: quote.total,
            vatRate: quote.vatRate, vatAmount: quote.vatAmount, couponCode: quote.couponCode,
            promisedMinDate: quote.promisedMinDate, promisedMaxDate: quote.promisedMaxDate,
          },
        });
      }

      // Assign the next ORD number under the same lock as the write.
      const existingKeys = await tx.objectStore('orders').getAllKeys();
      let maxOrderNum = 10000;
      for (const key of existingKeys) {
        const match = /^ORD-(\d+)$/.exec(String(key));
        if (match) {
          const num = Number(match[1]);
          if (Number.isFinite(num) && num > maxOrderNum) maxOrderNum = num;
        }
      }
      const metaNext = await tx.objectStore('meta').get('nextOrderNumber');
      const metaValue = typeof metaNext?.value === 'number' && Number.isFinite(metaNext.value) ? metaNext.value : 10001;
      const assignedOrderNum = Math.max(metaValue, maxOrderNum + 1);
      const orderId = `ORD-${assignedOrderNum}`;

      const cleanName = sanitizePlainText(payload.customer.name, 120);
      const cleanPhone = sanitizePlainText(payload.customer.phone, 40);
      const cleanEmail = payload.customer.email ? sanitizePlainText(payload.customer.email, 160) || undefined : undefined;
      const shippingMethodCfg = settings.shippingMethods?.find((m) => m.id === payload.shipping.method);
      const promiseHistory: OrderStatusHistoryEntry[] = quote._promise
        ? [{
            status: 'new', kind: 'delivery', changedAt: nowIso, changedByRole: 'system',
            note: formatPromiseRangeNeutral(quote._promise.minDate, quote._promise.maxDate),
          }]
        : [];

      const order: Order = {
        id: orderId,
        ...(payload.customerId ? { customerId: payload.customerId } : {}),
        source: payload.source,
        createdByStaffId: user.id,
        internalNote: payload.internalNote,
        items: quote.items,
        customer: { name: cleanName, phone: cleanPhone, email: cleanEmail },
        shipping: {
          region: payload.shipping.region,
          city: sanitizePlainText(payload.shipping.city, 100),
          street: payload.shipping.street ? sanitizePlainText(payload.shipping.street, 200) || undefined : undefined,
          building: payload.shipping.building ? sanitizePlainText(payload.shipping.building, 60) || undefined : undefined,
          apartment: payload.shipping.apartment ? sanitizePlainText(payload.shipping.apartment, 60) || undefined : undefined,
          address: sanitizePlainText(payload.shipping.address, 300),
          notes: payload.shipping.notes ? sanitizePlainText(payload.shipping.notes, 500) || undefined : undefined,
          method: payload.shipping.method,
          cost: quote.shippingCost,
          ...(shippingMethodCfg?.eta ? { eta: shippingMethodCfg.eta } : {}),
        },
        payment: payload.payment,
        // Staff-created orders always start unpaid; refund workflow is separate.
        paymentStatus: 'unpaid',
        subtotal: quote.subtotal,
        discount: quote.discount,
        total: quote.total,
        vatRate: quote.vatRate,
        vatAmount: quote.vatAmount,
        couponCode: quote.couponCode,
        status: 'new',
        statusHistory: [
          {
            status: 'new',
            changedAt: nowIso,
            changedBy: user.name,
            changedByRole: user.role,
            note: `Manual order via ${payload.source}`,
          },
          ...promiseHistory,
        ],
        ...(quote._promise
          ? {
              promisedMinDate: quote._promise.minDate,
              promisedMaxDate: quote._promise.maxDate,
              promisedMode: quote._promise.mode,
              promisedMethod: payload.shipping.method,
            }
          : {}),
        createdAt: nowIso,
        note: payload.note,
        version: 1,
        finance: computeOrderFinanceSnapshot({
          items: quote.items, total: quote.total, shippingMethod: payload.shipping.method,
          payment: payload.payment, vatAmount: quote.vatAmount, finance: resolveFinanceSettings(settings), nowMs,
          wholesale: quote._wholesale,
        }),
      };

      await tx.objectStore('orders').put(order);
      await tx.objectStore('meta').put({ key: 'nextOrderNumber', value: assignedOrderNum + 1 });
      if (quote._couponToIncrement) {
        await tx.objectStore('coupons').put(quote._couponToIncrement);
      }
      // Persist stock mutations derived from the original snapshot.
      const productIds: string[] = [];
      for (const [pid, prod] of quote._working) {
        const orig = quote._original.get(pid)!;
        const nextProd: Product = { ...prod, version: nextVersion(orig.version) };
        await tx.objectStore('products').put(nextProd);
        productIds.push(pid);
        // Emit movements per line, matching createOrder semantics.
        const orderedLines = Array.from(new Map(
          payload.items
            .filter((l) => l.productId === pid)
            .map((l) => [`${l.productId}::${l.variantId ?? ''}`, l]),
        ).values());
        for (const line of orderedLines) {
          const variant = line.variantId ? nextProd.variants?.find((v) => v.id === line.variantId) : undefined;
          const origVariant = line.variantId ? orig.variants?.find((v) => v.id === line.variantId) : undefined;
          const before = variant ? (origVariant?.stock ?? 0) : orig.stock;
          const after = variant ? (variant.stock ?? before) : nextProd.stock;
          const delta = before - after;
          if (delta > 0) {
            await tx.objectStore('stockMovements').put(buildStockMovementEntry({
              product: orig, delta: -delta, previousStock: before, nextStock: after,
              reason: 'order', refOrderId: orderId, variantId: line.variantId, createdAt: nowIso,
            }));
          }
        }
      }
      return { value: order, entityId: orderId, productIds };
    },
  ).then((result) => ({
    ...result,
    // Project replay responses through the same role filter as a fresh read.
    value: redactOrderForRole(result.value, useAuthStore.getState().role ?? 'customer'),
  }));
}
