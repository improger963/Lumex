import {
  calculateShippingCost,
  computeCouponDiscount,
  computeDiscountedPrice,
  computeIncludedVat,
  computeMargin,
  computeRawDiscountedPrice,
  computeSellingPrice,
  resolveProductPricing,
  roundTo10,
} from '../lib/pricing';
import type { PageContent } from './types';
import { assertProductPublishable } from './productOperations';
import { resolveStudioImageSrc } from '../lib/studioImages';
import { sanitizePlainText } from '../lib/notifications';
import { identifier, text, validate } from './operationCore';
import {
  dateKeyToUtcMs,
  estimateCartDelivery,
  estimateDelivery,
  formatPromiseRangeNeutral,
  isPickupReadyToday,
  isPromiseAtRisk,
  isPromiseOverdue,
  isValidDateKey,
  matchesDeliverySpeed,
  getStoreDateKey,
  resolveMethodForRegion,
  resolveShippingMethodConfig,
} from '../lib/delivery';
import { scoreProductRelevance } from '../lib/search';
import {
  coPurchaseCounts,
  countUnitsSold,
  MIN_BEST_SELLER_PRODUCTS,
  MIN_CO_PURCHASE_ORDERS,
  rankRelated,
} from '../lib/recommendations';
import {
  computeOrderFinanceSnapshot,
  evaluatePriceWarning,
  normalizeFinanceSettings,
  resolveFinancePeriod,
  resolveFinanceSettings,
} from '../lib/finance';
import { isRecordEffective } from '../lib/contentRules';
import { canViewCostPrice } from '../lib/permissions';
import { passwordSchema } from '../lib/validation';
import { useAuthStore } from '../store/authStore';
import { generateSalt, hashPassword, timingSafeEqual } from './crypto';
import { ensureContentSeeded } from './contentSeed';
import { pricingGroupFromRecord } from './mockApiCustomers';
import { getDb } from './db';
import {
  emitOrderOutboxAndNotification,
  enqueueOutboxNotifications,
  processBackInStockRestock,
} from './mockApiCommunication';
import {
  applyOutstandingRestock,
  cancelOrderInTx,
  readOutstandingRestock,
  stockLineKey,
} from './orderTransactions';
import {
  assertExpectedVersion,
  buildStockMovementEntry,
  CANCEL_WINDOW_MS,
  isOrderOwnedByUser,
  nextVersion,
  normalizeArmenianPhone,
  normalizePhoneDigits,
  paginate,
  recordAuditLog,
  redactOrderForRole,
  requireAuthorizedSession,
  requireSession,
  SESSION_TTL_MS,
  simulateNetwork,
  sleep,
  stripPassword,
  toAdminProduct,
  toPublicOrder,
  toPublicProduct,
} from './mockApiCore';
import {
  ApiError,
  type Address,
  type AddressPayload,
  type AdminDiscountsParams,
  type AdminOrdersParams,
  type AdminProduct,
  type AdminStats,
  type AdminStatsPeriod,
  type AdminUsersParams,
  type AuthResponse,
  type Brand,
  type BrandPayload,
  type Category,
  type CategoryPayload,
  type Coupon,
  type CouponPayload,
  type CreateOrderPayload,
  type CustomerRecord,
  type DiscountStatus,
  type DeliveryEstimate,
  type GetProductsParams,
  type NotificationTemplateKey,
  type Order,
  type OrderItem,
  type OrderStatus,
  type OrderStatusHistoryEntry,
  type Paginated,
  type Product,
  type ProductDiscount,
  type ProductPayload,
  type PromoRule,
  type PublicProduct,
  type RegisterPayload,
  type Session,
  type SitemapEntry,
  type StoreSettings,
  type StoredUser,
  type UpdateProfilePayload,
  type User,
  type UserRole,
} from './types';

function stockLineKeyLocal(productId: string, variantId?: string): string {
  return stockLineKey(productId, variantId);
}
void stockLineKeyLocal;

/**
 * Preserved for existing call sites; the shared helper now subtracts prior
 * cancel/restore entries and reserved return units so no path double-credits.
 */
async function readOrderStockDeductions(order: Order): Promise<Map<string, number>> {
  const db = await getDb();
  const tx = db.transaction(['orders', 'products', 'stockMovements', 'returns'], 'readonly');
  const outstanding = await readOutstandingRestock(tx as never, order);
  await tx.done;
  return outstanding;
}
void readOrderStockDeductions;

function filterAndSortProducts(
  all: Product[],
  params: GetProductsParams = {},
  nowMs = Date.now(),
  allowInternalCodeSearch = false,
  promoRules: PromoRule[] = [],
  brandsById?: Map<string, Brand>,
  categoriesById?: Map<string, Category>,
  delivery?: {
    settings: Partial<StoreSettings>;
    now: Date;
  },
): Product[] {
  const {
    q,
    categoryId,
    categoryIds,
    brandId,
    brandIds,
    specKeys,
    minPrice,
    maxPrice,
    inStock,
    discounted,
    stock,
    status,
    sort = 'new',
    activeOnly = true,
    deliverySpeed,
    deliveryRegion,
    pickupToday,
    freeShipping,
    onOrder,
  } = params;

  const query = q?.trim().toLowerCase();

  const deliveryNow = delivery?.now ?? new Date(nowMs);
  const deliverySettings = delivery?.settings;
  const methodId = resolveMethodForRegion(deliveryRegion);
  const estimateCache = new Map<string, DeliveryEstimate>();
  // Every delivery-aware decision (filter counts, results, sort) uses this one map.
  const estimateOf = (p: Product): DeliveryEstimate => {
    const cached = estimateCache.get(p.id);
    if (cached) return cached;
    const estimate = estimateDelivery(
      p,
      1,
      methodId,
      deliveryRegion,
      deliveryNow,
      deliverySettings,
    );
    estimateCache.set(p.id, estimate);
    return estimate;
  };

  const resolvedAll = all.map((p) =>
    resolveProductPricing(p, nowMs, promoRules),
  );
  const relevanceById = new Map<string, number>();

  const filtered = resolvedAll.filter((p) => {
    if (activeOnly && (!p.active || p.archivedAt)) return false;
    if (params.archived !== undefined && Boolean(p.archivedAt) !== params.archived) return false;
    if (status === 'active' && !p.active) return false;
    if (status === 'inactive' && p.active) return false;
    if (categoryId && p.categoryId !== categoryId) return false;
    if (categoryIds && categoryIds.length > 0 && !categoryIds.includes(p.categoryId)) {
      return false;
    }
    if (brandId && p.brandId !== brandId) return false;
    if (brandIds && brandIds.length > 0 && !brandIds.includes(p.brandId)) {
      return false;
    }
    if (specKeys && specKeys.length > 0) {
      const prodSpecs = p.specs.map(
        (s) => `${s.key.hy}::${s.value.hy}`,
      );
      if (!specKeys.some((sk) => prodSpecs.includes(sk))) {
        return false;
      }
    }
    if (inStock && p.stock <= 0) return false;
    if (
      discounted &&
      !(
        p.discountStatus === 'active' &&
        typeof p.originalPrice === 'number' &&
        p.originalPrice > p.price
      )
    ) {
      return false;
    }
    if (stock === 'out' && p.stock !== 0) return false;
    if (
      stock === 'low' &&
      p.stock > (p.lowStockThreshold ?? deliverySettings?.defaultLowStockThreshold ?? 3)
    ) {
      return false;
    }
    if (onOrder) {
      const mode = estimateOf(p).mode;
      if (mode !== 'on_order' && mode !== 'out_of_stock') return false;
    }
    if (pickupToday && !isPickupReadyToday(p, deliveryNow, deliverySettings)) return false;
    if (
      deliverySpeed &&
      deliverySpeed !== 'any' &&
      !matchesDeliverySpeed(estimateOf(p), deliverySpeed)
    ) {
      return false;
    }
    if (freeShipping) {
      const threshold = deliverySettings?.freeShippingThreshold;
      if (typeof threshold === 'number' && threshold > 0 && p.price < threshold) {
        return false;
      }
    }
    if (typeof minPrice === 'number' && p.price < minPrice) return false;
    if (typeof maxPrice === 'number' && p.price > maxPrice) return false;
    if (query) {
      const codeDigits = query.startsWith('#') ? query.slice(1).trim() : query;
      const matchesInternalCode =
        allowInternalCodeSearch &&
        codeDigits.length > 0 &&
        /^\d+$/.test(codeDigits) &&
        String(p.internalCode ?? '').startsWith(codeDigits);
      const score = scoreProductRelevance(p, query, {
        brandName: brandsById?.get(p.brandId)?.name,
        categoryName: categoriesById?.get(p.categoryId)?.name,
      });
      const matchesBarcode = Boolean(p.barcode?.toLowerCase().includes(query));
      if (!matchesInternalCode && !matchesBarcode && score <= 0) return false;
      relevanceById.set(p.id, matchesInternalCode || matchesBarcode ? 150 : score);
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (sort === 'relevance' && query) {
      const sa = relevanceById.get(a.id) ?? 0;
      const sb = relevanceById.get(b.id) ?? 0;
      if (sb !== sa) return sb - sa;
    }
    switch (sort) {
      case 'delivery_asc': {
        const ea = estimateOf(a);
        const eb = estimateOf(b);
        if (ea.maxDays !== eb.maxDays) return ea.maxDays - eb.maxDays;
        if (ea.minDays !== eb.minDays) return ea.minDays - eb.minDays;
        return a.price - b.price;
      }
      case 'featured': {
        const aDisc = a.discountStatus === 'active' ? a.discountPercent : 0;
        const bDisc = b.discountStatus === 'active' ? b.discountPercent : 0;
        if (bDisc !== aDisc) return bDisc - aDisc;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      case 'price_asc':
        return a.price - b.price;
      case 'price_desc':
        return b.price - a.price;
      case 'name':
        return a.name.hy.localeCompare(b.name.hy, 'hy');
      case 'name_desc':
        return b.name.hy.localeCompare(a.name.hy, 'hy');
      case 'stock_asc':
        return a.stock - b.stock;
      case 'stock_desc':
        return b.stock - a.stock;
      case 'internalCode_asc':
        return (a.internalCode ?? 0) - (b.internalCode ?? 0);
      case 'internalCode_desc':
        return (b.internalCode ?? 0) - (a.internalCode ?? 0);
      case 'createdAt_asc':
        return (
          new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        );
      case 'createdAt_desc':
      case 'new':
      default:
        return (
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
    }
  });

  // Default catalog order keeps on-order items last so the first screen is
  // always honest about what can actually ship now.
  if (sort === 'new' && !onOrder) {
    const ready: Product[] = [];
    const delayed: Product[] = [];
    for (const p of filtered) {
      const mode = estimateOf(p).mode;
      if (mode === 'on_order' || mode === 'out_of_stock') {
        delayed.push(p);
      } else {
        ready.push(p);
      }
    }
    return ready.concat(delayed);
  }

  return filtered;
}

// ---------------- PUBLIC CATALOG ----------------

export async function getProducts(
  params: GetProductsParams = {},
): Promise<Paginated<PublicProduct>> {
  await simulateNetwork();
  const db = await getDb();
  const [all, promoRules, brands, categories, settings] = await Promise.all([
    db.getAll('products'),
    db.getAll('promoRules'),
    db.getAll('brands'),
    db.getAll('categories'),
    getOrInitSettings(),
  ]);
  const brandsById = new Map(brands.map((b) => [b.id, b]));
  const catsById = new Map(categories.map((c) => [c.id, c]));
  const nowMs = Date.now();
  const filtered = filterAndSortProducts(
    all,
    {
      ...params,
      activeOnly: params.activeOnly ?? true,
    },
    nowMs,
    false,
    promoRules,
    brandsById,
    catsById,
    { settings, now: new Date(nowMs) },
  );
  // Paginate before projecting: `toPublicProduct` clones + strips every product,
  // so slicing first keeps a 24-card page from projecting the whole catalog.
  const page = paginate(filtered, params.page ?? 1, params.pageSize ?? 24);
  return {
    ...page,
    items: page.items.map((p) => toPublicProduct(p, nowMs, promoRules)),
  };
}

export async function getProduct(
  slug: string,
  options?: { allowInactivePreview?: boolean },
): Promise<PublicProduct> {
  await simulateNetwork();
  const db = await getDb();
  const [product, promoRules] = await Promise.all([
    db.getFromIndex('products', 'by-slug', slug),
    db.getAll('promoRules'),
  ]);
  if (!product) {
    throw new ApiError(404, 'NOT_FOUND', `Product "${slug}" not found`);
  }
  if (!product.active) {
    let canPreview = false;
    if (options?.allowInactivePreview) {
      const { token } = useAuthStore.getState();
      if (token) {
        const session = await db.get('sessions', token);
        if (session && new Date(session.expiresAt).getTime() > Date.now()) {
          const staff = await db.get('users', session.userId);
          if (
            staff &&
            !staff.blocked &&
            (staff.role === 'admin' || staff.role === 'manager')
          ) {
            canPreview = true;
          }
        }
      }
    }
    if (!canPreview) {
      throw new ApiError(404, 'NOT_FOUND', `Product "${slug}" not found`);
    }
  }
  return toPublicProduct(product, Date.now(), promoRules);
}

export async function getSitemapEntries(): Promise<SitemapEntry[]> {
  await simulateNetwork(false);
  const db = await getDb();
  await ensureContentSeeded(db);
  const [products, categories, brands, contentRecords] = await Promise.all([
    db.getAll('products'),
    db.getAll('categories'),
    db.getAll('brands'),
    db.getAll('content'),
  ]);
  const entries: SitemapEntry[] = [
    { loc: '/', type: 'page' },
    { loc: '/catalog', type: 'page' },
    { loc: '/brands', type: 'page' },
    { loc: '/faq', type: 'page' },
    { loc: '/contact', type: 'page' },
    { loc: '/track-order', type: 'page' },
    { loc: '/legal/delivery', type: 'page' },
    { loc: '/legal/returns', type: 'page' },
    { loc: '/legal/privacy', type: 'page' },
    { loc: '/legal/terms', type: 'page' },
  ];
  const dedicatedSlugs = new Set(['contact', 'delivery', 'returns', 'privacy', 'terms']);
  const nowMs = Date.now();
  for (const record of contentRecords) {
    if (record.kind !== 'page' || !isRecordEffective(record, nowMs)) continue;
    const pageData = record.data as PageContent;
    const slug = (pageData.slug || record.key.replace(/^page:/, '')).trim().toLowerCase();
    if (!slug || dedicatedSlugs.has(slug)) continue;
    entries.push({
      loc: `/page/${slug}`,
      type: 'page',
      lastmod: record.updatedAt,
      label: pageData.title,
    });
  }
  for (const cat of [...categories].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
    entries.push({
      loc: `/category/${cat.slug}`,
      type: 'category',
      label: cat.name,
    });
  }
  for (const brand of brands) {
    entries.push({
      loc: `/catalog?brand=${encodeURIComponent(brand.slug)}`,
      type: 'brand',
      label: brand.name,
    });
  }
  for (const prod of products) {
    if (!prod.active) continue;
    entries.push({
      loc: `/product/${prod.slug}`,
      type: 'product',
      lastmod: prod.createdAt,
      label: prod.seo?.title ?? prod.name,
    });
  }
  return entries;
}

export async function getProductsByIds(
  ids: string[],
  activeOnly = false,
): Promise<PublicProduct[]> {
  await simulateNetwork();
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (uniqueIds.length === 0) return [];
  const db = await getDb();
  const nowMs = Date.now();
  const [rows, promoRules] = await Promise.all([
    Promise.all(uniqueIds.map((id) => db.get('products', id))),
    db.getAll('promoRules'),
  ]);
  return rows
    .filter((p): p is Product => Boolean(p) && (!activeOnly || Boolean(p?.active)))
    .map((p) => toPublicProduct(p, nowMs, promoRules));
}

export async function getCategories(): Promise<Category[]> {
  await simulateNetwork();
  const db = await getDb();
  const all = await db.getAll('categories');
  return all.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

export async function getBrands(): Promise<Brand[]> {
  await simulateNetwork();
  const db = await getDb();
  return db.getAll('brands');
}

/**
 * Related products for a product page.
 *
 * Ranking lives in lib/recommendations so every surface agrees on what
 * "related" means: shared taxonomy, shared spec values and a comparable price.
 * No popularity claim is made here.
 */
export async function getRelatedProducts(
  productId: string,
  limit = 4,
): Promise<PublicProduct[]> {
  await simulateNetwork();
  const db = await getDb();
  const [target, all, promoRules] = await Promise.all([
    db.get('products', productId),
    db.getAll('products'),
    db.getAll('promoRules'),
  ]);
  if (!target) {
    throw new ApiError(404, 'NOT_FOUND', 'Product not found');
  }
  const nowMs = Date.now();
  const ranked = rankRelated(
    target,
    all.filter((p) => p.active && p.id !== productId),
    limit,
  );
  return ranked.map((p) => toPublicProduct(p, nowMs, promoRules));
}

export type CoPurchaseResult = {
  products: PublicProduct[];
  /**
   * How the list was assembled. `orders` means each product was actually bought
   * alongside this one; `category` means it is a related-products fallback and
   * must never be labelled as a co-purchase.
   */
  basis: 'orders' | 'category';
  /** Strongest co-purchase count behind the list; 0 on the fallback path. */
  signalOrders: number;
};

/**
 * Products that appear in the same orders as `productId`.
 *
 * Reversed orders are excluded and a product only qualifies once at least
 * MIN_CO_PURCHASE_ORDERS separate orders agree, so one coincidental basket never
 * becomes a "frequently bought together" claim. When nothing qualifies the
 * caller receives a clearly separated related-products fallback.
 */
export async function getFrequentlyBoughtTogether(
  productId: string,
  limit = 3,
): Promise<CoPurchaseResult> {
  await simulateNetwork();
  const db = await getDb();
  const [target, all, orders, promoRules] = await Promise.all([
    db.get('products', productId),
    db.getAll('products'),
    db.getAll('orders'),
    db.getAll('promoRules'),
  ]);
  if (!target) {
    throw new ApiError(404, 'NOT_FOUND', 'Product not found');
  }
  const nowMs = Date.now();
  const productsById = new Map(all.map((p) => [p.id, p]));
  const counted = orders.filter(
    (order) => order.status !== 'cancelled' && order.status !== 'returned',
  );

  const coPurchased: Product[] = [];
  let signalOrders = 0;
  for (const counter of coPurchaseCounts(counted, productId)) {
    if (coPurchased.length >= limit) break;
    if (counter.orders < MIN_CO_PURCHASE_ORDERS) break;
    const product = productsById.get(counter.productId);
    if (!product || !product.active || product.stock <= 0) continue;
    coPurchased.push(product);
    signalOrders = Math.max(signalOrders, counter.orders);
  }

  if (coPurchased.length > 0) {
    return {
      products: coPurchased.map((p) => toPublicProduct(p, nowMs, promoRules)),
      basis: 'orders',
      signalOrders,
    };
  }

  const related = rankRelated(
    target,
    all.filter((p) => p.active && p.stock > 0 && p.categoryId === target.categoryId),
    limit,
  );
  return {
    products: related.map((p) => toPublicProduct(p, nowMs, promoRules)),
    basis: 'category',
    signalOrders: 0,
  };
}

export type BestSellerResult = {
  products: PublicProduct[];
  /** `orders` only when a verified sales history backs the ranking. */
  basis: 'orders' | 'none';
  /** Units behind the returned list; 0 when there is no history. */
  unitsSold: number;
};

/**
 * Best sellers derived from real order lines.
 *
 * There is no synthetic popularity source: without a sales history the feed is
 * empty (`basis: 'none'`) and the homepage drops the rail instead of showing an
 * arbitrary list under a "popular" heading.
 */
export async function getBestSellerProducts(
  limit = 8,
): Promise<BestSellerResult> {
  await simulateNetwork();
  const db = await getDb();
  const [all, orders, promoRules] = await Promise.all([
    db.getAll('products'),
    db.getAll('orders'),
    db.getAll('promoRules'),
  ]);
  const nowMs = Date.now();
  const productsById = new Map(all.map((p) => [p.id, p]));
  const counted = orders.filter(
    (order) => order.status !== 'cancelled' && order.status !== 'returned',
  );

  const ranked: Product[] = [];
  let unitsSold = 0;
  for (const counter of countUnitsSold(counted)) {
    if (ranked.length >= limit) break;
    const product = productsById.get(counter.productId);
    if (!product || !product.active) continue;
    ranked.push(product);
    unitsSold += counter.units;
  }

  if (ranked.length < MIN_BEST_SELLER_PRODUCTS) {
    return { products: [], basis: 'none', unitsSold: 0 };
  }
  return {
    products: ranked.map((p) => toPublicProduct(p, nowMs, promoRules)),
    basis: 'orders',
    unitsSold,
  };
}

// ---------------- PUBLIC ORDERS ----------------

export async function validateCoupon(
  code: string,
  subtotal: number,
  customerPhone?: string,
): Promise<{
  valid: boolean;
  type?: 'percent' | 'fixed';
  value?: number;
  discount?: number;
  minSubtotal?: number;
  expiresAt?: string;
  reason?:
    | 'invalid'
    | 'not_started'
    | 'expired'
    | 'min_subtotal'
    | 'usage_limit'
    | 'per_user_limit';
}> {
  await simulateNetwork();
  const db = await getDb();
  const cleanCode = code.trim().toUpperCase();
  const coupon = await db.getFromIndex('coupons', 'by-code', cleanCode);
  if (!coupon || !coupon.active) {
    return { valid: false, reason: 'invalid' };
  }
  const activeUserId = useAuthStore.getState().user?.id;
  let userUsedCount = 0;
  if (coupon.perUserLimit && coupon.perUserLimit > 0) {
    const orders = await db.getAll('orders');
    const phoneDigits = customerPhone ? normalizePhoneDigits(customerPhone) : '';
    userUsedCount = orders.filter(
      (o) =>
        o.status !== 'cancelled' &&
        o.status !== 'returned' &&
        o.couponCode?.toUpperCase() === cleanCode &&
        ((activeUserId && o.userId === activeUserId) ||
          (phoneDigits.length > 0 &&
            normalizePhoneDigits(o.customer.phone) === phoneDigits)),
    ).length;
  }

  const evalResult = computeCouponDiscount(
    { ...coupon, userUsedCount },
    subtotal,
  );
  if (!evalResult.valid) {
    return {
      valid: false,
      reason: evalResult.reason,
      ...(evalResult.reason === 'min_subtotal' && coupon.minSubtotal !== undefined
        ? { minSubtotal: coupon.minSubtotal }
        : {}),
    };
  }
  return {
    valid: true,
    type: coupon.type,
    value: coupon.value,
    discount: evalResult.discount,
    ...(coupon.minSubtotal !== undefined ? { minSubtotal: coupon.minSubtotal } : {}),
    ...(coupon.expiresAt ? { expiresAt: coupon.expiresAt } : {}),
  };
}

export async function createOrder(
  payload: CreateOrderPayload,
): Promise<Order> {
  await simulateNetwork();
  if (!payload.items || payload.items.length === 0) {
    throw new ApiError(400, 'EMPTY_ORDER', 'Order must contain at least 1 item');
  }

  const aggregatedByKey = new Map<
    string,
    { productId: string; variantId?: string; qty: number }
  >();

  for (const reqItem of payload.items) {
    if (!Number.isFinite(reqItem.qty) || reqItem.qty <= 0) {
      throw new ApiError(400, 'INVALID_QTY', 'Quantity must be positive');
    }
    const qty = Math.floor(reqItem.qty);
    const key = `${reqItem.productId}::${reqItem.variantId ?? ''}`;
    const prev = aggregatedByKey.get(key);
    aggregatedByKey.set(key, {
      productId: reqItem.productId,
      variantId: reqItem.variantId,
      qty: (prev?.qty ?? 0) + qty,
    });
  }

  const cleanIdempotencyKey = payload.idempotencyKey?.trim() || undefined;

  const db = await getDb();
  const [settings, promoRules] = await Promise.all([
    getOrInitSettings(),
    db.getAll('promoRules'),
  ]);
  const tx = db.transaction(
    ['orders', 'products', 'coupons', 'meta', 'stockMovements', 'customers'],
    'readwrite',
  );
  const productsStore = tx.objectStore('products');
  const metaStore = tx.objectStore('meta');
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Run C: resolve the purchasing customer's wholesale tier up front so every
  // line is priced with it and the finance snapshot records what was applied.
  // A guest (no userId) or an untagged account yields `tier` undefined.
  const pricingUserId = payload.userId || useAuthStore.getState().user?.id;
  let wholesaleGroup: 'wholesale' | 'vip' | undefined;
  if (pricingUserId) {
    const customerRecord = (await tx
      .objectStore('customers')
      .index('by-user')
      .get(pricingUserId)) as CustomerRecord | undefined;
    wholesaleGroup = pricingGroupFromRecord(customerRecord);
  }
  const wholesaleTier = wholesaleGroup
    ? {
        group: wholesaleGroup,
        wholesalePercent: settings.wholesaleDiscountPercent,
        vipPercent: settings.vipDiscountPercent,
        volumeTiers: settings.volumeTiers,
      }
    : undefined;

  if (cleanIdempotencyKey) {
    try {
      const existingByIdem = await tx
        .objectStore('orders')
        .index('by-idempotency')
        .get(cleanIdempotencyKey);
      if (existingByIdem) {
        await tx.done;
        return existingByIdem;
      }
    } catch {
      // ignore if index unavailable in partial test mocks
    }
  }

  const originalProducts = new Map<string, Product>();
  const workingProducts = new Map<string, Product>();
  const lineMovements: {
    product: Product;
    delta: number;
    prevStock: number;
    nextStock: number;
    variantId?: string;
  }[] = [];
  const resolvedItems: OrderItem[] = [];
  // Run D: which pricing path(s) actually fired across the lines, for the snapshot hint.
  const wholesaleModes = new Set<'percent' | 'volume' | 'override'>();

  for (const line of aggregatedByKey.values()) {
    let working = workingProducts.get(line.productId);
    if (!working) {
      const fetched = await productsStore.get(line.productId);
      // A discontinued product is never purchasable, whatever the backorder policy.
      if (!fetched || !fetched.active || fetched.availabilityType === 'discontinued') {
        throw new ApiError(
          400,
          'PRODUCT_UNAVAILABLE',
          `Product ${line.productId} is unavailable`,
        );
      }
      originalProducts.set(line.productId, fetched);
      working = {
        ...fetched,
        variants: fetched.variants?.map((v) => ({ ...v })),
      };
      workingProducts.set(line.productId, working);
    }

    const variant = line.variantId
      ? working.variants?.find((v) => v.id === line.variantId)
      : undefined;

    if (line.variantId && working.variants && working.variants.length > 0 && !variant) {
      throw new ApiError(
        400,
        'PRODUCT_UNAVAILABLE',
        `Variant ${line.variantId} for ${working.sku} is unavailable`,
      );
    }

    if (variant && typeof variant.stock === 'number') {
      // Same backorder policy as a plain line: a short variant is still sellable
      // while the store allows on-order purchases.
      const allowOnOrder = settings.delivery?.allowOnOrderPurchases ?? true;
      if (variant.stock < line.qty && !allowOnOrder) {
        throw new ApiError(
          409,
          'OUT_OF_STOCK',
          `Insufficient stock for ${working.sku}${variant.skuSuffix ?? ''}`,
          {
            productId: working.id,
            variantId: variant.id,
            available: variant.stock,
          },
        );
      }
      const prevStock = variant.stock;
      const fromStock = Math.min(variant.stock, line.qty);
      variant.stock -= fromStock;
      working.stock = Math.max(0, working.stock - fromStock);
      if (fromStock > 0) {
        lineMovements.push({
          product: working,
          delta: -fromStock,
          prevStock,
          nextStock: variant.stock,
          variantId: variant.id,
        });
      }
    } else {
      const canBackorder =
        working.stock < line.qty &&
        (settings.delivery?.allowOnOrderPurchases ?? true);
      if (working.stock < line.qty && !canBackorder) {
        throw new ApiError(
          409,
          'OUT_OF_STOCK',
          `Insufficient stock for ${working.sku}`,
          { productId: working.id, available: working.stock },
        );
      }
      const prevStock = working.stock;
      const fromStock = Math.min(working.stock, line.qty);
      working.stock = Math.max(0, working.stock - fromStock);
      if (fromStock > 0) {
        lineMovements.push({
          product: working,
          delta: -fromStock,
          prevStock,
          nextStock: working.stock,
        });
      }
    }

    const resolvedProduct = resolveProductPricing(
      originalProducts.get(line.productId)!,
      nowMs,
      promoRules,
      wholesaleTier ? { ...wholesaleTier, qty: line.qty } : undefined,
    );
    if (resolvedProduct.wholesaleApplied?.mode) {
      wholesaleModes.add(resolvedProduct.wholesaleApplied.mode);
    }
    const unitPrice = Math.max(
      10,
      resolvedProduct.price + (variant?.priceDelta ?? 0),
    );
    resolvedItems.push({
      productId: working.id,
      ...(variant ? { variantId: variant.id, variantLabel: variant.label } : {}),
      name: working.name,
      price: unitPrice,
      qty: line.qty,
      // Cost snapshot: margin history must survive later cost changes.
      ...(typeof working.cost === 'number' && Number.isFinite(working.cost)
        ? { cost: Math.round(working.cost) }
        : {}),
    });
  }

  const productsToUpdate: Product[] = Array.from(workingProducts.values()).map(
    (p) => ({
      ...p,
      version: nextVersion(originalProducts.get(p.id)?.version),
    }),
  );

  const subtotal = resolvedItems.reduce(
    (sum, item) => sum + item.price * item.qty,
    0,
  );

  // Run D: wholesale minimum-order value gate for tagged customers only.
  if (wholesaleGroup) {
    const minOrder = settings.wholesaleMinOrderValue;
    if (
      typeof minOrder === 'number' &&
      Number.isInteger(minOrder) &&
      minOrder > 0 &&
      subtotal < minOrder
    ) {
      throw new ApiError(
        400,
        'WHOLESALE_MIN_ORDER',
        `Wholesale orders require a minimum subtotal of ${minOrder}`,
        { min: minOrder, subtotal },
      );
    }
  }

  const { cost: shippingCost } = calculateShippingCost({
    method: payload.shipping.method,
    regionId: payload.shipping.region,
    subtotal,
    settings,
  });

  const activeUserId = payload.userId || useAuthStore.getState().user?.id;
  let discount = 0;
  let appliedCoupon: string | undefined;
  let couponRejected = false;
  let couponToIncrement: Coupon | null = null;

  if (payload.couponCode?.trim()) {
    const code = sanitizePlainText(payload.couponCode, 60).toUpperCase();
    const coupon = await tx.objectStore('coupons').index('by-code').get(code);
    let userUsedCount = 0;
    if (coupon?.perUserLimit && coupon.perUserLimit > 0) {
      const allOrders = await tx.objectStore('orders').getAll();
      const phoneDigits = normalizePhoneDigits(payload.customer.phone);
      userUsedCount = allOrders.filter(
        (o) =>
          o.status !== 'cancelled' &&
          o.status !== 'returned' &&
          o.couponCode?.toUpperCase() === code &&
          ((activeUserId && o.userId === activeUserId) ||
            normalizePhoneDigits(o.customer.phone) === phoneDigits),
      ).length;
    }
    const couponEval = computeCouponDiscount(
      coupon ? { ...coupon, userUsedCount } : null,
      subtotal,
      nowMs,
    );
    if (coupon && couponEval.valid) {
      discount = couponEval.discount;
      appliedCoupon = code;
      couponToIncrement = {
        ...coupon,
        usedCount: (coupon.usedCount ?? 0) + 1,
        version: nextVersion(coupon.version),
      };
    } else {
      couponRejected = true;
    }
  }

  const total = Math.max(0, subtotal - discount + shippingCost);
  const vatRate = settings.vatRate ?? 20;
  const vatAmount = computeIncludedVat(total, vatRate);
  const financeSettings = resolveFinanceSettings(settings);
  const appliedWholesalePercent =
    wholesaleGroup === 'wholesale'
      ? settings.wholesaleDiscountPercent
      : wholesaleGroup === 'vip'
        ? settings.vipDiscountPercent
        : undefined;
  const wholesaleMode: 'percent' | 'volume' | 'override' | 'mixed' | undefined =
    wholesaleModes.size === 0
      ? undefined
      : wholesaleModes.size === 1
        ? Array.from(wholesaleModes)[0]
        : 'mixed';
  const wholesaleApplied =
    wholesaleGroup && wholesaleMode
      ? {
          group: wholesaleGroup,
          percent:
            typeof appliedWholesalePercent === 'number' &&
            Number.isInteger(appliedWholesalePercent) &&
            appliedWholesalePercent >= 1 &&
            appliedWholesalePercent <= 100
              ? appliedWholesalePercent
              : 0,
          mode: wholesaleMode,
        }
      : undefined;
  const financeSnapshot = computeOrderFinanceSnapshot({
    items: resolvedItems,
    total,
    shippingMethod: payload.shipping.method,
    payment: payload.payment,
    vatAmount,
    finance: financeSettings,
    nowMs,
    wholesale: wholesaleApplied,
  });

  const [existingOrderKeys, nextOrderMeta] = await Promise.all([
    tx.objectStore('orders').getAllKeys(),
    metaStore.get('nextOrderNumber'),
  ]);
  let maxOrderNum = 10000;
  for (const key of existingOrderKeys) {
    const match = /^ORD-(\d+)$/.exec(String(key));
    if (match) {
      const num = Number(match[1]);
      if (Number.isFinite(num) && num > maxOrderNum) {
        maxOrderNum = num;
      }
    }
  }
  const metaNextOrderNum =
    typeof nextOrderMeta?.value === 'number' &&
    Number.isFinite(nextOrderMeta.value)
      ? nextOrderMeta.value
      : 10001;
  const assignedOrderNum = Math.max(metaNextOrderNum, maxOrderNum + 1);
  const orderId = `ORD-${assignedOrderNum}`;

  const shippingMethodCfg = settings.shippingMethods?.find(
    (m) => m.id === payload.shipping.method,
  );

  // Freeze the delivery promise at placement. Later setting changes must never
  // rewrite this order, so both date keys are stored on the record.
  const promise = estimateCartDelivery(
    resolvedItems.map((item) => ({
      product: originalProducts.get(item.productId) ?? { stock: item.qty },
      quantity: item.qty,
    })),
    resolveShippingMethodConfig(shippingMethodCfg ?? payload.shipping.method, settings),
    payload.shipping.region,
    new Date(nowMs),
    settings,
  );
  const promiseHistory: OrderStatusHistoryEntry[] = promise
    ? [
        {
          status: 'new',
          kind: 'delivery',
          changedAt: nowIso,
          changedByRole: 'system',
          note: formatPromiseRangeNeutral(promise.minDate, promise.maxDate),
        },
      ]
    : [];

  const cleanCustomerName = sanitizePlainText(payload.customer.name, 120);
  const cleanCustomerPhone = sanitizePlainText(payload.customer.phone, 40);
  const cleanCustomerEmail = payload.customer.email
    ? sanitizePlainText(payload.customer.email, 160) || undefined
    : undefined;
  const cleanCity = sanitizePlainText(payload.shipping.city, 100);
  const cleanStreet = payload.shipping.street
    ? sanitizePlainText(payload.shipping.street, 200) || undefined
    : undefined;
  const cleanBuilding = payload.shipping.building
    ? sanitizePlainText(payload.shipping.building, 60) || undefined
    : undefined;
  const cleanApartment = payload.shipping.apartment
    ? sanitizePlainText(payload.shipping.apartment, 60) || undefined
    : undefined;
  const cleanAddress = sanitizePlainText(payload.shipping.address, 300);
  const cleanShippingNotes = payload.shipping.notes
    ? sanitizePlainText(payload.shipping.notes, 500) || undefined
    : undefined;
  const cleanNote = payload.note
    ? sanitizePlainText(payload.note, 1000) || undefined
    : undefined;

  const order: Order = {
    id: orderId,
    ...(activeUserId ? { userId: activeUserId } : {}),
    ...(payload.visitorId ? { visitorId: payload.visitorId } : {}),
    items: resolvedItems,
    customer: {
      name: cleanCustomerName,
      phone: cleanCustomerPhone,
      email: cleanCustomerEmail,
    },
    shipping: {
      region: payload.shipping.region,
      city: cleanCity,
      street: cleanStreet,
      building: cleanBuilding,
      apartment: cleanApartment,
      address: cleanAddress,
      notes: cleanShippingNotes,
      method: payload.shipping.method,
      cost: shippingCost,
      ...(shippingMethodCfg?.eta ? { eta: shippingMethodCfg.eta } : {}),
    },
    payment: payload.payment,
    paymentStatus: 'unpaid',
    subtotal,
    discount,
    total,
    vatRate,
    vatAmount,
    couponCode: appliedCoupon,
    couponRejected: couponRejected || undefined,
    status: 'new',
    statusHistory: [
      {
        status: 'new',
        changedAt: nowIso,
        changedBy: cleanCustomerName,
        changedByRole: 'customer',
      },
      ...promiseHistory,
    ],
    ...(promise
      ? {
          promisedMinDate: promise.minDate,
          promisedMaxDate: promise.maxDate,
          promisedMode: promise.mode,
          promisedMethod: payload.shipping.method,
        }
      : {}),
    createdAt: nowIso,
    note: cleanNote,
    version: 1,
    ...(cleanIdempotencyKey ? { idempotencyKey: cleanIdempotencyKey } : {}),
    finance: financeSnapshot,
  };

  await tx.objectStore('orders').put(order);
  await metaStore.put({
    key: 'nextOrderNumber',
    value: assignedOrderNum + 1,
  });
  if (couponToIncrement) {
    await tx.objectStore('coupons').put(couponToIncrement);
  }
  for (const updatedProduct of productsToUpdate) {
    await productsStore.put(updatedProduct);
  }
  for (const mv of lineMovements) {
    await tx.objectStore('stockMovements').put(
      buildStockMovementEntry({
        product: originalProducts.get(mv.product.id)!,
        delta: mv.delta,
        previousStock: mv.prevStock,
        nextStock: mv.nextStock,
        reason: 'order',
        refOrderId: orderId,
        variantId: mv.variantId,
        createdAt: nowIso,
      }),
    );
  }
  await tx.done;
  await emitOrderOutboxAndNotification(db, order, 'order_new');

  return toPublicOrder(order);
}

/**
 * Retrieves an order by ID and phone verification.
 * Verification rule: matches if the normalized full phone matches OR
 * if a 4-digit suffix lookup matches the end of the stored phone.
 */
export async function getOrder(orderId: string, phone: string): Promise<Order> {
  await simulateNetwork();
  const db = await getDb();
  const order = await db.get('orders', orderId.trim().toUpperCase());
  if (!order) {
    throw new ApiError(404, 'NOT_FOUND', 'Order not found');
  }

  const storedDigits = normalizePhoneDigits(order.customer.phone);
  const inputDigits = normalizePhoneDigits(phone);

  const exactMatch = inputDigits.length > 0 && storedDigits === inputDigits;
  const last4Match =
    inputDigits.length === 4 && storedDigits.endsWith(inputDigits);

  if (!exactMatch && !last4Match) {
    throw new ApiError(403, 'PHONE_MISMATCH', 'Phone number does not match order');
  }

  return toPublicOrder(order);
}

// ---------------- AUTH (MOCK) ----------------

async function createSessionForUser(userId: string): Promise<Session> {
  const db = await getDb();
  const now = Date.now();
  const token =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : generateSalt();
  const session: Session = {
    token,
    userId,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + SESSION_TTL_MS).toISOString(),
  };
  await db.put('sessions', session);
  return session;
}

const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_LOCK_MS = 60 * 1000;
const LOGIN_ATTEMPT_KEY = 'lumex_login_attempts';
const memoryLoginAttempts: Record<string, { count: number; lockedUntil: number }> = {};

function readLoginAttempts(): Record<string, { count: number; lockedUntil: number }> {
  if (typeof window === 'undefined') return memoryLoginAttempts;
  try {
    const raw = window.localStorage.getItem(LOGIN_ATTEMPT_KEY);
    return raw ? (JSON.parse(raw) as Record<string, { count: number; lockedUntil: number }>) : {};
  } catch {
    return memoryLoginAttempts;
  }
}

function writeLoginAttempts(map: Record<string, { count: number; lockedUntil: number }>) {
  Object.assign(memoryLoginAttempts, map);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOGIN_ATTEMPT_KEY, JSON.stringify(map));
    } catch {
      // ignore storage quota errors
    }
  }
}

export async function login(
  email: string,
  password: string,
): Promise<AuthResponse> {
  await simulateNetwork(false);
  const normalizedEmail = email.trim().toLowerCase();
  const attemptsMap = readLoginAttempts();
  const attempt = attemptsMap[normalizedEmail];
  const now = Date.now();
  if (attempt && attempt.lockedUntil > now) {
    const retryAfterSeconds = Math.ceil((attempt.lockedUntil - now) / 1000);
    throw new ApiError(
      429,
      'RATE_LIMITED',
      `Too many login attempts. Try again in ${retryAfterSeconds}s`,
      { retryAfterSeconds },
    );
  }

  const db = await getDb();
  const user = await db.getFromIndex('users', 'by-email', normalizedEmail);

  const recordFailure = () => {
    const prevCount = attempt && attempt.lockedUntil <= now ? attempt.count : 0;
    const nextCount = prevCount + 1;
    attemptsMap[normalizedEmail] = {
      count: nextCount,
      lockedUntil: nextCount >= MAX_LOGIN_ATTEMPTS ? Date.now() + LOGIN_LOCK_MS : 0,
    };
    writeLoginAttempts(attemptsMap);
  };

  if (!user) {
    recordFailure();
    await sleep(300);
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const computedHash = await hashPassword(password, user.passwordSalt ?? '');
  const isValid = timingSafeEqual(computedHash, user.passwordHash ?? '');

  if (!isValid) {
    recordFailure();
    await sleep(300);
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  if (user.blocked) {
    throw new ApiError(403, 'USER_BLOCKED', 'Account is blocked');
  }

  delete attemptsMap[normalizedEmail];
  writeLoginAttempts(attemptsMap);

  const session = await createSessionForUser(user.id);
  const safeUser = stripPassword(user);
  return { user: safeUser, token: session.token };
}

export async function register(payload: RegisterPayload): Promise<AuthResponse> {
  await simulateNetwork(false);
  const db = await getDb();
  const email = payload.email.trim().toLowerCase();
  const existingEmail = await db.getFromIndex('users', 'by-email', email);
  if (existingEmail) {
    throw new ApiError(409, 'EMAIL_TAKEN', 'Email is already registered');
  }

  const normalizedPhone = normalizeArmenianPhone(payload.phone);
  const normalizedDigits = normalizePhoneDigits(normalizedPhone);
  const allUsers = await db.getAll('users');
  const existingPhone = allUsers.find(
    (u) => normalizePhoneDigits(u.phone) === normalizedDigits,
  );
  if (existingPhone) {
    throw new ApiError(
      409,
      'PHONE_TAKEN',
      'Phone number is already registered',
    );
  }

  const salt = generateSalt();
  const passwordHash = await hashPassword(payload.password, salt);

  const newUser: StoredUser = {
    id: `user-${generateSalt().slice(0, 8)}`,
    name: payload.name.trim(),
    email,
    phone: normalizedPhone,
    role: 'customer',
    passwordSalt: salt,
    passwordHash,
    createdAt: new Date().toISOString(),
  };

  await db.put('users', newUser);
  const session = await createSessionForUser(newUser.id);
  const safeUser = stripPassword(newUser);
  return { user: safeUser, token: session.token };
}

export async function me(): Promise<User | null> {
  const { ensureSeeded } = await import('./seed');
  await ensureSeeded();
  const { token } = useAuthStore.getState();
  if (!token) return null;

  await sleep(120);
  const db = await getDb();
  const session = await db.get('sessions', token);
  if (!session) {
    return null;
  }
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    await db.delete('sessions', token);
    return null;
  }
  const stored = await db.get('users', session.userId);
  if (!stored || stored.blocked) {
    await db.delete('sessions', token);
    return null;
  }
  return stripPassword(stored);
}

export async function logout(): Promise<void> {
  await simulateNetwork(false);
  const { token } = useAuthStore.getState();
  if (token) {
    const db = await getDb();
    await db.delete('sessions', token);
  }
  useAuthStore.getState().logout();
}

export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<{ ok: true }> {
  await simulateNetwork(false);
  const { db, user, session } = await requireSession();

  const currentHash = await hashPassword(
    currentPassword,
    user.passwordSalt ?? '',
  );
  if (!timingSafeEqual(currentHash, user.passwordHash ?? '')) {
    throw new ApiError(400, 'WRONG_PASSWORD', 'Current password is incorrect');
  }

  const parsed = passwordSchema.safeParse(newPassword);
  if (!parsed.success) {
    throw new ApiError(
      400,
      'INVALID_PASSWORD',
      'New password does not meet requirements',
    );
  }

  const newSalt = generateSalt();
  const newHash = await hashPassword(parsed.data, newSalt);

  const updatedUser: StoredUser = {
    ...user,
    passwordSalt: newSalt,
    passwordHash: newHash,
  };

  const userSessions = await db.getAllFromIndex('sessions', 'by-user', user.id);
  const tx = db.transaction(['users', 'sessions'], 'readwrite');
  await tx.objectStore('users').put(updatedUser);
  for (const s of userSessions) {
    if (s.token !== session.token) {
      await tx.objectStore('sessions').delete(s.token);
    }
  }
  await tx.done;

  return { ok: true };
}

export async function requestPasswordReset(
  email: string,
): Promise<{ ok: true }> {
  await simulateNetwork(false);
  const cleanEmail = email.trim().toLowerCase();
  const db = await getDb();
  const existingUser = await db.getFromIndex('users', 'by-email', cleanEmail);
  if (existingUser) {
    demoResetTokens.set(generateToken(), {
      userId: existingUser.id,
      expiresAt: Date.now() + 60 * 60 * 1000,
    });
    await enqueueOutboxNotifications(db, {
      templateKey: 'password_reset',
      userId: existingUser.id,
      email: existingUser.email,
      phone: existingUser.phone,
      relatedEntityType: 'user',
      relatedEntityId: existingUser.id,
      vars: { customerName: existingUser.name },
    });
  }
  if (import.meta.env.DEV) {
    console.info('[mock] password reset requested for', cleanEmail);
  }
  return { ok: true };
}

/**
 * Demo-mode token store for the reset/verify flows. Lives in memory only —
 * never persisted, and the raw token is never logged. It exists so the same
 * pages work under VITE_AUTH_MODE=demo; backend mode talks to Laravel and
 * never touches this map.
 */
const demoResetTokens = new Map<string, { userId: string; expiresAt: number }>();
const demoVerifyTokens = new Map<string, { userId: string; expiresAt: number }>();

function generateToken(): string {
  return (
    crypto.randomUUID().replaceAll('-', '') +
    crypto.randomUUID().replaceAll('-', '').slice(0, 16)
  );
}

function consumeDemoToken(
  store: Map<string, { userId: string; expiresAt: number }>,
  token: string,
): string {
  const entry = store.get(token);
  if (!entry) {
    throw new ApiError(400, 'TOKEN_INVALID', 'This link is invalid or has already been used');
  }
  store.delete(token);
  if (entry.expiresAt < Date.now()) {
    throw new ApiError(400, 'TOKEN_INVALID', 'This link has expired');
  }
  return entry.userId;
}

export async function resetPassword(
  token: string,
  password: string,
): Promise<{ ok: true }> {
  await simulateNetwork(false);
  const userId = consumeDemoToken(demoResetTokens, token);
  const db = await getDb();
  const user = await db.get('users', userId);
  if (!user) {
    throw new ApiError(400, 'TOKEN_INVALID', 'This link is invalid or has already been used');
  }

  const parsed = passwordSchema.safeParse(password);
  if (!parsed.success) {
    throw new ApiError(
      422,
      'VALIDATION_ERROR',
      'New password does not meet requirements',
    );
  }

  const newSalt = generateSalt();
  await db.put('users', {
    ...user,
    passwordSalt: newSalt,
    passwordHash: await hashPassword(parsed.data, newSalt),
  });
  return { ok: true };
}

export async function verifyEmail(
  token: string,
): Promise<{ ok: true; email?: string }> {
  await simulateNetwork(false);
  const userId = consumeDemoToken(demoVerifyTokens, token);
  const db = await getDb();
  const user = await db.get('users', userId);
  if (!user) {
    throw new ApiError(400, 'TOKEN_INVALID', 'This link is invalid or has already been used');
  }
  const updated: StoredUser = {
    ...user,
    emailVerified: true,
  };
  await db.put('users', updated);
  return { ok: true, email: updated.email };
}

export async function resendVerification(
  email: string,
): Promise<{ ok: true }> {
  await simulateNetwork(false);
  const cleanEmail = email.trim().toLowerCase();
  const db = await getDb();
  const existingUser = await db.getFromIndex('users', 'by-email', cleanEmail);
  if (existingUser) {
    demoVerifyTokens.set(generateToken(), {
      userId: existingUser.id,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    });
    await enqueueOutboxNotifications(db, {
      templateKey: 'password_reset',
      userId: existingUser.id,
      email: existingUser.email,
      phone: existingUser.phone,
      relatedEntityType: 'user',
      relatedEntityId: existingUser.id,
      vars: { customerName: existingUser.name },
    });
  }
  // Enumeration-safe: same answer whether or not the account exists.
  return { ok: true };
}

export async function updateProfile(
  payload: UpdateProfilePayload,
): Promise<User> {
  await simulateNetwork(false);
  const { db, user } = await requireSession();

  const normalizedPhone = normalizeArmenianPhone(payload.phone);
  const normalizedDigits = normalizePhoneDigits(normalizedPhone);
  const allUsers = await db.getAll('users');
  const conflict = allUsers.find(
    (u) =>
      u.id !== user.id && normalizePhoneDigits(u.phone) === normalizedDigits,
  );
  if (conflict) {
    throw new ApiError(
      409,
      'PHONE_TAKEN',
      'Phone number is already registered',
    );
  }

  const updated: StoredUser = {
    ...user,
    name: payload.name.trim(),
    phone: normalizedPhone,
  };
  await db.put('users', updated);
  return stripPassword(updated);
}

// ---------------- CUSTOMER ACCOUNT ----------------

export async function getMyOrders(): Promise<Order[]> {
  await simulateNetwork(false);
  const { db, user } = await requireSession();
  const allOrders = await db.getAll('orders');
  return allOrders
    .filter((o) => isOrderOwnedByUser(o, user))
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    )
    .map(toPublicOrder);
}

export async function getMyOrder(id: string): Promise<Order> {
  await simulateNetwork(false);
  const { db, user } = await requireSession();
  const order = await db.get('orders', id.trim());
  if (!order || !isOrderOwnedByUser(order, user)) {
    throw new ApiError(404, 'NOT_FOUND', 'Order not found');
  }
  return toPublicOrder(order);
}

export async function cancelMyOrder(id: string): Promise<Order> {
  await simulateNetwork(false);
  const { db, user } = await requireSession();
  const order = await db.get('orders', id.trim());
  if (!order || !isOrderOwnedByUser(order, user)) {
    throw new ApiError(404, 'NOT_FOUND', 'Order not found');
  }

  const ageMs = Date.now() - new Date(order.createdAt).getTime();
  if (order.status !== 'new' || ageMs > CANCEL_WINDOW_MS) {
    throw new ApiError(
      400,
      'CANNOT_CANCEL',
      'Order can only be cancelled within 1 hour while status is new',
    );
  }

  const nowIso = new Date().toISOString();
  const tx = db.transaction(['orders', 'products', 'stockMovements', 'returns'], 'readwrite');
  const { updated: updatedOrder, products: restored } = await cancelOrderInTx({
    tx: tx as never,
    order,
    actor: user,
    actorRole: 'customer',
    reason: 'Customer self-cancellation',
    nowIso,
  });
  await tx.done;

  await emitOrderOutboxAndNotification(db, updatedOrder, 'order_cancelled');
  for (const { prev, next } of restored.values()) {
    await processBackInStockRestock(db, next, prev.stock, next.stock);
  }

  return toPublicOrder(updatedOrder);
}

export async function getMyAddresses(): Promise<Address[]> {
  await simulateNetwork(false);
  const { db, user } = await requireSession();
  const items = await db.getAllFromIndex('addresses', 'by-user', user.id);
  return items.sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

export async function createAddress(
  payload: AddressPayload,
): Promise<Address> {
  await simulateNetwork(false);
  const { db, user } = await requireSession();
  const existing = await db.getAllFromIndex('addresses', 'by-user', user.id);

  const newAddress: Address = {
    id: `addr-${generateSalt().slice(0, 8)}`,
    userId: user.id,
    label: payload.label.trim(),
    recipientName: payload.recipientName.trim(),
    phone: normalizeArmenianPhone(payload.phone),
    region: payload.region,
    city: payload.city.trim(),
    address: payload.address.trim(),
    isDefault: Boolean(payload.isDefault),
    createdAt: new Date().toISOString(),
  };

  const tx = db.transaction('addresses', 'readwrite');
  if (newAddress.isDefault) {
    for (const addr of existing) {
      if (addr.isDefault) {
        await tx.store.put({ ...addr, isDefault: false });
      }
    }
  }
  await tx.store.put(newAddress);
  await tx.done;

  return newAddress;
}

export async function updateAddress(
  id: string,
  payload: Partial<AddressPayload>,
): Promise<Address> {
  await simulateNetwork(false);
  const { db, user } = await requireSession();
  const target = await db.get('addresses', id);
  if (!target || target.userId !== user.id) {
    throw new ApiError(404, 'NOT_FOUND', 'Address not found');
  }

  const updated: Address = {
    ...target,
    label: payload.label !== undefined ? payload.label.trim() : target.label,
    recipientName:
      payload.recipientName !== undefined
        ? payload.recipientName.trim()
        : target.recipientName,
    phone:
      payload.phone !== undefined
        ? normalizeArmenianPhone(payload.phone)
        : target.phone,
    region: payload.region !== undefined ? payload.region : target.region,
    city: payload.city !== undefined ? payload.city.trim() : target.city,
    address:
      payload.address !== undefined ? payload.address.trim() : target.address,
    isDefault:
      payload.isDefault !== undefined ? Boolean(payload.isDefault) : target.isDefault,
  };

  const existing = await db.getAllFromIndex('addresses', 'by-user', user.id);
  const tx = db.transaction('addresses', 'readwrite');
  if (updated.isDefault) {
    for (const addr of existing) {
      if (addr.id !== id && addr.isDefault) {
        await tx.store.put({ ...addr, isDefault: false });
      }
    }
  }
  await tx.store.put(updated);
  await tx.done;

  return updated;
}

export async function deleteAddress(id: string): Promise<void> {
  await simulateNetwork(false);
  const { db, user } = await requireSession();
  const target = await db.get('addresses', id);
  if (!target || target.userId !== user.id) {
    throw new ApiError(404, 'NOT_FOUND', 'Address not found');
  }
  await db.delete('addresses', id);
}

export async function setDefaultAddress(id: string): Promise<Address> {
  await simulateNetwork(false);
  const { db, user } = await requireSession();
  const target = await db.get('addresses', id);
  if (!target || target.userId !== user.id) {
    throw new ApiError(404, 'NOT_FOUND', 'Address not found');
  }

  const existing = await db.getAllFromIndex('addresses', 'by-user', user.id);
  let updatedTarget: Address = { ...target, isDefault: true };

  const tx = db.transaction('addresses', 'readwrite');
  for (const addr of existing) {
    const nextIsDefault = addr.id === id;
    if (addr.isDefault !== nextIsDefault) {
      const next = { ...addr, isDefault: nextIsDefault };
      await tx.store.put(next);
      if (addr.id === id) updatedTarget = next;
    }
  }
  await tx.done;

  return updatedTarget;
}

// ---------------- SETTINGS ----------------

async function getOrInitSettings(): Promise<StoreSettings> {
  const db = await getDb();
  const stored = await db.get('settings', 'default');
  if (stored) {
    const { id: _ignored, ...rest } = stored;
    return {
      ...rest,
      defaultMarkupPercent: rest.defaultMarkupPercent ?? 50,
    };
  }
  const { buildDefaultStoreSettings } = await import('./seed');
  const defaults = buildDefaultStoreSettings();
  await db.put('settings', { id: 'default', ...defaults });
  return defaults;
}

export async function adminGetSettings(): Promise<StoreSettings> {
  await simulateNetwork(false);
  const settings = await getOrInitSettings();
  let isStaff = false;
  if (useAuthStore.getState().token) {
    try {
      const { user } = await requireSession();
      isStaff = user.role === 'admin' || user.role === 'manager';
    } catch {
      isStaff = false;
    }
  }
  if (isStaff) {
    return { ...settings, finance: resolveFinanceSettings(settings) };
  }
  // Public callers must never receive cost/margin inputs or the default markup.
  const {
    defaultMarkupPercent: _ignoredMarkup,
    finance: _ignoredFinance,
    ...publicSettings
  } = settings;
  return publicSettings;
}

export async function adminUpdateSettings(
  payload: StoreSettings & { expectedVersion?: number },
): Promise<StoreSettings> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin']);
  if (
    payload.defaultMarkupPercent !== undefined &&
    (!Number.isFinite(payload.defaultMarkupPercent) ||
      payload.defaultMarkupPercent < 0 ||
      payload.defaultMarkupPercent > 500)
  ) {
    throw new ApiError(
      400,
      'INVALID_MARKUP',
      'Default markup must be between 0 and 500',
    );
  }
  const previous = await getOrInitSettings();
  const { expectedVersion, ...cleanPayload } = payload;
  assertExpectedVersion(previous, expectedVersion);

  // Preserve finance inputs when the store settings form saves: the form does
  // not own them, and dropping the block would silently zero every profit KPI.
  const finance = cleanPayload.finance
    ? normalizeFinanceSettings(cleanPayload.finance, cleanPayload.vatRate)
    : previous.finance;

  const next: StoreSettings = {
    ...cleanPayload,
    defaultMarkupPercent: cleanPayload.defaultMarkupPercent ?? 50,
    ...(finance
      ? {
          finance,
          // One source of truth for VAT: when the owner uses the Finance tax
          // mode, the order VAT rate mirrors it (0 for turnover/none).
          vatRate: finance.taxMode === 'vat' ? finance.vatRate : 0,
        }
      : {}),
    updatedAt: new Date().toISOString(),
    version: nextVersion(previous.version),
  };
  await db.put('settings', { id: 'default', ...next });
  await recordAuditLog(db, {
    actor: user,
    action: 'update_settings',
    entityType: 'settings',
    entityId: 'default',
    summary: `Updated store settings`,
    before: {
      defaultMarkupPercent: previous.defaultMarkupPercent,
      vatRate: previous.vatRate,
      freeShippingThreshold: previous.freeShippingThreshold,
      version: previous.version ?? 1,
    },
    after: {
      defaultMarkupPercent: next.defaultMarkupPercent,
      vatRate: next.vatRate,
      freeShippingThreshold: next.freeShippingThreshold,
      version: next.version,
    },
  });
  return next;
}

// ---------------- ADMIN ----------------

const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  new: ['confirmed', 'packed', 'cancelled'],
  confirmed: ['packed', 'shipped', 'cancelled'],
  packed: ['shipped', 'cancelled'],
  shipped: ['delivered', 'cancelled', 'returned'],
  delivered: ['returned'],
  cancelled: [],
  returned: [],
};

export async function adminGetProducts(
  params: GetProductsParams = {},
): Promise<Paginated<AdminProduct>> {
  await simulateNetwork(false);
  const { user } = await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  const [all, promoRules, settings] = await Promise.all([
    db.getAll('products'),
    db.getAll('promoRules'),
    getOrInitSettings(),
  ]);
  const nowMs = Date.now();
  const canSeeCost = canViewCostPrice(user.role);
  if (params.health === 'profitWarnings' && !canSeeCost) throw new ApiError(403, 'FORBIDDEN', 'Cost access required');
  const incoming = params.incomingOnly ? new Set((await db.getAll('purchases'))
    .filter((purchase) => ['ordered', 'partially_received'].includes(purchase.status))
    .flatMap((purchase) => purchase.lines.filter((line) => line.received < line.quantity).map((line) => line.productId))) : null;
  const healthyFilter = all.filter((p) => {
    if (incoming && !incoming.has(p.id)) return false;
    if (params.health === 'missingPhotos') return !p.images.some((src) => resolveStudioImageSrc(src.trim()));
    if (params.health === 'missingPrices') return !Number.isFinite(p.price) || p.price <= 0;
    if (params.health === 'profitWarnings') return evaluatePriceWarning({ price: resolveProductPricing(p, nowMs, promoRules).price, cost: p.cost, finance: resolveFinanceSettings(settings) }).level !== 'ok';
    return true;
  });
  const filtered = filterAndSortProducts(
    healthyFilter,
    {
      ...params,
      activeOnly: params.activeOnly ?? false,
    },
    nowMs,
    true,
    promoRules,
    undefined,
    undefined,
    { settings, now: new Date(nowMs) },
  );
  // Project only the requested page: `toAdminProduct` recomputes margin for every
  // row, so a 20-row admin page must not project the whole catalog.
  const page = paginate(filtered, params.page ?? 1, params.pageSize ?? 20);
  return {
    ...page,
    items: page.items.map((p) =>
      toAdminProduct(p, nowMs, promoRules, canSeeCost),
    ),
  };
}

export async function adminGetProduct(id: string): Promise<AdminProduct> {
  await simulateNetwork(false);
  const { user } = await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  const [product, promoRules] = await Promise.all([
    db.get('products', id),
    db.getAll('promoRules'),
  ]);
  if (!product) {
    throw new ApiError(404, 'NOT_FOUND', 'Product not found');
  }
  return toAdminProduct(product, Date.now(), promoRules, canViewCostPrice(user.role));
}

function normalizeAndValidateDiscount(
  discount: ProductDiscount,
  originalPrice: number,
): ProductDiscount {
  if (discount.type !== 'percent' && discount.type !== 'fixed') {
    throw new ApiError(400, 'INVALID_DISCOUNT', 'Invalid discount type');
  }
  if (typeof discount.value !== 'number' || !Number.isFinite(discount.value)) {
    throw new ApiError(400, 'INVALID_DISCOUNT', 'Discount value is required');
  }
  if (discount.type === 'percent') {
    if (discount.value < 1 || discount.value > 100) {
      throw new ApiError(
        400,
        'INVALID_DISCOUNT',
        'Percent discount must be between 1 and 100',
      );
    }
  } else if (discount.value <= 0 || discount.value >= originalPrice) {
    throw new ApiError(
      400,
      'INVALID_DISCOUNT',
      'Fixed discount must be positive and less than original price',
    );
  }

  const startsAt = discount.startsAt?.trim() || undefined;
  const endsAt = discount.endsAt?.trim() || undefined;

  let startMs: number | undefined;
  let endMs: number | undefined;

  if (startsAt) {
    startMs = Date.parse(startsAt);
    if (!Number.isFinite(startMs)) {
      throw new ApiError(400, 'INVALID_DISCOUNT_DATES', 'Invalid start date');
    }
  }
  if (endsAt) {
    endMs = Date.parse(endsAt);
    if (!Number.isFinite(endMs)) {
      throw new ApiError(400, 'INVALID_DISCOUNT_DATES', 'Invalid end date');
    }
  }
  if (startMs !== undefined && endMs !== undefined && endMs <= startMs) {
    throw new ApiError(
      400,
      'INVALID_DISCOUNT_DATES',
      'End date must be after start date',
    );
  }

  const campaignId =
    typeof discount.campaignId === 'string' ? discount.campaignId.trim() : '';
  const promotionName =
    discount.name &&
    typeof discount.name.hy === 'string' &&
    typeof discount.name.ru === 'string'
      ? { hy: discount.name.hy.trim(), ru: discount.name.ru.trim() }
      : undefined;

  const normalized: ProductDiscount = {
    type: discount.type,
    value: discount.value,
    active: Boolean(discount.active),
    ...(startsAt ? { startsAt: new Date(startMs!).toISOString() } : {}),
    ...(endsAt ? { endsAt: new Date(endMs!).toISOString() } : {}),
    ...(promotionName && (promotionName.hy || promotionName.ru)
      ? { name: promotionName }
      : {}),
    ...(campaignId ? { campaignId } : {}),
    ...(discount.draft ? { draft: true } : {}),
    ...(discount.archived ? { archived: true } : {}),
  };

  const rawDiscounted = computeRawDiscountedPrice(originalPrice, normalized);
  if (rawDiscounted <= 0 || rawDiscounted >= originalPrice) {
    throw new ApiError(
      400,
      'INVALID_DISCOUNT',
      'Discounted price must be positive and less than original price',
    );
  }

  return normalized;
}

export async function adminCreateProduct(
  payload: ProductPayload,
): Promise<AdminProduct> {
  await simulateNetwork(false);
  const { user } = await requireAuthorizedSession(['admin', 'manager']);

  const canSeeCost = canViewCostPrice(user.role);
  if (
    canSeeCost &&
    'cost' in payload &&
    payload.cost !== undefined &&
    (typeof payload.cost !== 'number' ||
      !Number.isFinite(payload.cost) ||
      payload.cost <= 0)
  ) {
    throw new ApiError(400, 'INVALID_COST', 'Cost must be greater than 0');
  }
  if (
    canSeeCost &&
    'markupPercent' in payload &&
    payload.markupPercent !== undefined &&
    (typeof payload.markupPercent !== 'number' ||
      !Number.isFinite(payload.markupPercent) ||
      payload.markupPercent < 0 ||
      payload.markupPercent > 500)
  ) {
    throw new ApiError(
      400,
      'INVALID_MARKUP',
      'Markup must be between 0 and 500',
    );
  }

  const settings = await getOrInitSettings();
  const defaultMarkup = settings.defaultMarkupPercent ?? 50;

  let nextCost = canSeeCost ? payload.cost : undefined;
  const nextMarkupPercent =
    canSeeCost && payload.markupPercent !== undefined
      ? payload.markupPercent
      : defaultMarkup;

  if (nextCost === undefined) {
    if (
      typeof payload.originalPrice === 'number' &&
      Number.isFinite(payload.originalPrice) &&
      payload.originalPrice > 0
    ) {
      nextCost = Math.max(
        10,
        roundTo10(payload.originalPrice / (1 + nextMarkupPercent / 100)),
      );
    } else {
      throw new ApiError(
        400,
        canSeeCost ? 'INVALID_COST' : 'INVALID_ORIGINAL_PRICE',
        canSeeCost ? 'Cost must be greater than 0' : 'Selling price must be greater than 0',
      );
    }
  }

  const sellingFromCost = computeSellingPrice(nextCost, nextMarkupPercent);
  let baseOriginalPrice: number;
  if ('originalPrice' in payload && payload.originalPrice !== undefined) {
    if (
      typeof payload.originalPrice !== 'number' ||
      !Number.isFinite(payload.originalPrice) ||
      payload.originalPrice <= 0
    ) {
      throw new ApiError(
        400,
        'INVALID_ORIGINAL_PRICE',
        'Original price must be greater than 0',
      );
    }
    baseOriginalPrice = payload.originalPrice;
  } else {
    baseOriginalPrice = sellingFromCost;
  }

  if (baseOriginalPrice <= 0) {
    throw new ApiError(400, 'INVALID_COST', 'Computed price must be positive');
  }

  let normalizedDiscount: ProductDiscount | undefined;
  let computedPrice = baseOriginalPrice;
  let storedOriginalPrice: number | undefined;

  if (payload.discount) {
    normalizedDiscount = normalizeAndValidateDiscount(
      payload.discount,
      baseOriginalPrice,
    );
    storedOriginalPrice = baseOriginalPrice;
    computedPrice = computeDiscountedPrice(
      baseOriginalPrice,
      normalizedDiscount,
    ).price;
  }

  const db = await getDb();
  const cleanSlug = payload.slug.trim().toLowerCase();
  const cleanSku = payload.sku.trim();

  const {
    price: _ignoredClientPrice,
    originalPrice: _ignoredOrig,
    discount: _ignoredDisc,
    expectedVersion: _ignoredExpectedVersion,
    ...restPayload
  } = payload as ProductPayload & {
    internalCode?: unknown;
    margin?: unknown;
    marginPercent?: unknown;
    discountStatus?: unknown;
    discountPercent?: unknown;
  };
  delete restPayload.internalCode;
  delete restPayload.margin;
  delete restPayload.marginPercent;
  delete restPayload.discountStatus;
  delete restPayload.discountPercent;
  if ('supplierId' in restPayload) restPayload.supplierId = validate(identifier.optional(), restPayload.supplierId);
  if ('supplierProductCode' in restPayload) restPayload.supplierProductCode = validate(text(100).optional(), restPayload.supplierProductCode);

  const tx = db.transaction(['products', 'meta', 'suppliers'], 'readwrite');
  const productStore = tx.objectStore('products');
  const metaStore = tx.objectStore('meta');

  let product: Product;
  try {
    if (restPayload.supplierId && !(await tx.objectStore('suppliers').get(restPayload.supplierId))?.active) {
      throw new ApiError(400, 'INVALID_SUPPLIER', 'Select an active supplier');
    }
    const existingSlug = await productStore.index('by-slug').get(cleanSlug);
    if (existingSlug) {
      throw new ApiError(409, 'SLUG_TAKEN', 'Product slug already exists');
    }

    const allProducts = await productStore.getAll();
    const existingSku = allProducts.find(
      (p) => p.sku.trim().toLowerCase() === cleanSku.toLowerCase(),
    );
    if (existingSku) {
      throw new ApiError(409, 'SKU_TAKEN', 'Product SKU already exists');
    }

    const counterMeta = await metaStore.get('nextInternalCode');
    const maxExistingCode = allProducts.reduce(
      (max, p) =>
        typeof p.internalCode === 'number' && p.internalCode > max
          ? p.internalCode
          : max,
      999,
    );
    const metaNextCode =
      typeof counterMeta?.value === 'number' && Number.isFinite(counterMeta.value)
        ? counterMeta.value
        : 1000;
    const assignedInternalCode = Math.max(metaNextCode, maxExistingCode + 1);

    product = {
      ...restPayload,
      cost: nextCost,
      markupPercent: nextMarkupPercent,
      price: computedPrice,
      ...(storedOriginalPrice !== undefined
        ? { originalPrice: storedOriginalPrice }
        : {}),
      ...(normalizedDiscount ? { discount: normalizedDiscount } : {}),
      slug: cleanSlug,
      sku: cleanSku,
      internalCode: assignedInternalCode,
      version: 1,
      id: `prod-${assignedInternalCode}-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      createdAt: new Date().toISOString(),
    };

    assertProductPublishable(product);
    await productStore.put(product);
    await metaStore.put({
      key: 'nextInternalCode',
      value: assignedInternalCode + 1,
    });
  } catch (err) {
    try {
      tx.abort();
    } catch {
      // ignore if already aborted
    }
    await tx.done.catch(() => undefined);
    throw err;
  }

  await tx.done;
  await recordAuditLog(db, {
    actor: user,
    action: 'create_product',
    entityType: 'product',
    entityId: product.id,
    summary: `Created product ${product.sku} (#${product.internalCode})`,
    after: { sku: product.sku, price: product.price, stock: product.stock },
  });
  const promoRules = await db.getAll('promoRules');
  return toAdminProduct(product, Date.now(), promoRules, canSeeCost);
}

export async function adminUpdateProduct(
  id: string,
  payload: Partial<ProductPayload>,
): Promise<AdminProduct> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const existing = await db.get('products', id);
  if (!existing) {
    throw new ApiError(404, 'NOT_FOUND', 'Product not found');
  }
  const canSeeCost = canViewCostPrice(user.role);
  assertExpectedVersion(toAdminProduct(existing, Date.now(), [], canSeeCost), payload.expectedVersion);
  const nextCost =
    canSeeCost && payload.cost !== undefined ? payload.cost : existing.cost;
  const nextMarkupPercent =
    canSeeCost && payload.markupPercent !== undefined
      ? payload.markupPercent
      : existing.markupPercent;

  if (
    typeof nextCost !== 'number' ||
    !Number.isFinite(nextCost) ||
    nextCost <= 0
  ) {
    throw new ApiError(400, 'INVALID_COST', 'Cost must be greater than 0');
  }
  if (
    typeof nextMarkupPercent !== 'number' ||
    !Number.isFinite(nextMarkupPercent) ||
    nextMarkupPercent < 0 ||
    nextMarkupPercent > 500
  ) {
    throw new ApiError(
      400,
      'INVALID_MARKUP',
      'Markup must be between 0 and 500',
    );
  }

  const sellingFromCost = computeSellingPrice(nextCost, nextMarkupPercent);

  let baseOriginalPrice: number;
  if ('originalPrice' in payload && payload.originalPrice !== undefined) {
    if (
      typeof payload.originalPrice !== 'number' ||
      !Number.isFinite(payload.originalPrice) ||
      payload.originalPrice <= 0
    ) {
      throw new ApiError(
        400,
        'INVALID_ORIGINAL_PRICE',
        'Original price must be greater than 0',
      );
    }
    baseOriginalPrice = payload.originalPrice;
  } else if (
    canSeeCost &&
    (payload.cost !== undefined || payload.markupPercent !== undefined)
  ) {
    baseOriginalPrice = sellingFromCost;
  } else {
    baseOriginalPrice = existing.originalPrice ?? existing.price;
  }

  if (baseOriginalPrice <= 0) {
    throw new ApiError(400, 'INVALID_COST', 'Computed price must be positive');
  }

  let nextDiscount: ProductDiscount | undefined;
  if ('discount' in payload) {
    nextDiscount = payload.discount
      ? normalizeAndValidateDiscount(payload.discount, baseOriginalPrice)
      : undefined;
  } else if (existing.discount) {
    nextDiscount = normalizeAndValidateDiscount(
      existing.discount,
      baseOriginalPrice,
    );
  }

  const nextOriginalPrice = nextDiscount ? baseOriginalPrice : undefined;
  const nextPrice = nextDiscount
    ? computeDiscountedPrice(baseOriginalPrice, nextDiscount).price
    : baseOriginalPrice;

  const nextSlug =
    payload.slug !== undefined ? payload.slug.trim().toLowerCase() : existing.slug;
  const nextSku =
    payload.sku !== undefined ? payload.sku.trim() : existing.sku;

  if (nextSlug !== existing.slug) {
    const slugConflict = await db.getFromIndex('products', 'by-slug', nextSlug);
    if (slugConflict && slugConflict.id !== id) {
      throw new ApiError(409, 'SLUG_TAKEN', 'Product slug already exists');
    }
  }

  if (nextSku.toLowerCase() !== existing.sku.trim().toLowerCase()) {
    const allProducts = await db.getAll('products');
    const skuConflict = allProducts.find(
      (p) =>
        p.id !== id &&
        p.sku.trim().toLowerCase() === nextSku.toLowerCase(),
    );
    if (skuConflict) {
      throw new ApiError(409, 'SKU_TAKEN', 'Product SKU already exists');
    }
  }

  const {
    price: _ignoredClientPrice,
    originalPrice: _ignoredOrig,
    discount: _ignoredDisc,
    expectedVersion: _ignoredExpectedVersion,
    ...restPayload
  } = payload as Partial<ProductPayload> & {
    internalCode?: unknown;
    margin?: unknown;
    marginPercent?: unknown;
    discountStatus?: unknown;
    discountPercent?: unknown;
  };
  delete restPayload.internalCode;
  delete restPayload.margin;
  delete restPayload.marginPercent;
  delete restPayload.discountStatus;
  delete restPayload.discountPercent;
  if ('supplierId' in restPayload) restPayload.supplierId = validate(identifier.optional(), restPayload.supplierId);
  if ('supplierProductCode' in restPayload) restPayload.supplierProductCode = validate(text(100).optional(), restPayload.supplierProductCode);

  const updated: Product = {
    ...existing,
    ...restPayload,
    cost: nextCost,
    markupPercent: nextMarkupPercent,
    price: nextPrice,
    slug: nextSlug,
    sku: nextSku,
    internalCode: existing.internalCode,
    version: nextVersion(existing.version),
    id: existing.id,
    createdAt: existing.createdAt,
  };
  if (nextOriginalPrice !== undefined) {
    updated.originalPrice = nextOriginalPrice;
  } else {
    delete updated.originalPrice;
  }
  if (nextDiscount) {
    updated.discount = nextDiscount;
  } else {
    delete updated.discount;
  }

  if (existing.archivedAt) updated.active = false;
  assertProductPublishable(updated);
  const tx = db.transaction(['products', 'stockMovements', 'auditLogs', 'suppliers', 'purchases'], 'readwrite');
  try {
    if (updated.supplierId && updated.supplierId !== existing.supplierId && !(await tx.objectStore('suppliers').get(updated.supplierId))?.active) {
      throw new ApiError(400, 'INVALID_SUPPLIER', 'Select an active supplier');
    }
    const purchases = await tx.objectStore('purchases').getAll();
    if (purchases.some((purchase) => purchase.lines.some((line) => line.productId === id && line.variantId &&
      !updated.variants?.some((variant) => variant.id === line.variantId && typeof variant.stock === 'number')))) {
      throw new ApiError(409, 'PRODUCT_RETAIL_HISTORY', 'Keep variants referenced by purchase history');
    }
    const products = tx.objectStore('products');
    const current = await products.get(id);
    if (!current) throw new ApiError(404, 'NOT_FOUND', 'Product not found');
    // Recheck within the write lock, including explicit overwrite attempts.
    assertExpectedVersion(toAdminProduct(current, Date.now(), [], canViewCostPrice(user.role)), existing.version ?? 1);
    const allProducts = await products.getAll();
    if (allProducts.some((product) => product.id !== id && product.slug === nextSlug)) {
      throw new ApiError(409, 'SLUG_TAKEN', 'Product slug already exists');
    }
    if (allProducts.some((product) => product.id !== id && product.sku.trim().toLowerCase() === nextSku.toLowerCase())) {
      throw new ApiError(409, 'SKU_TAKEN', 'Product SKU already exists');
    }
    await products.put(updated);
    if (updated.stock !== existing.stock) {
      await tx.objectStore('stockMovements').put(buildStockMovementEntry({
        product: existing,
        delta: updated.stock - existing.stock,
        previousStock: existing.stock,
        nextStock: updated.stock,
        reason: 'correction',
        actorId: user.id,
        actorName: user.name,
        note: 'Product form update',
      }));
    }
    await tx.objectStore('auditLogs').put({
      id: `audit-${crypto.randomUUID()}`, actorId: user.id, actorName: user.name, actorRole: user.role,
      action: 'update_product', entityType: 'product', entityId: id,
      summary: `Updated product ${updated.sku}`,
      before: { price: existing.price, stock: existing.stock, active: existing.active },
      after: { price: updated.price, stock: updated.stock, active: updated.active },
      createdAt: new Date().toISOString(),
    });
    await tx.done;
  } catch (error) {
    try { tx.abort(); } catch { /* The transaction may already be aborted. */ }
    await tx.done.catch(() => undefined);
    throw error;
  }
  await processBackInStockRestock(db, updated, existing.stock, updated.stock, user).catch(() => undefined);
  const promoRules = await db.getAll('promoRules');
  return toAdminProduct(updated, Date.now(), promoRules, canSeeCost);
}

export async function adminDeleteProduct(id: string): Promise<void> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const tx = db.transaction(['products', 'orders', 'meta', 'auditLogs', 'purchases'], 'readwrite');
  try {
    const existing = await tx.objectStore('products').get(id);
    const orders = await tx.objectStore('orders').getAll();
    if ((await tx.objectStore('purchases').getAll()).some((purchase) => purchase.lines.some((line) => line.productId === id))) {
      throw new ApiError(409, 'PRODUCT_RETAIL_HISTORY', 'Archive products with purchasing history');
    }
    if (!existing || orders.some((order) => order.items.some((item) => item.productId === id))) {
      throw new ApiError(existing ? 409 : 404, existing ? 'PRODUCT_HAS_ORDERS' : 'NOT_FOUND', 'Archive products with order history');
    }
    await tx.objectStore('meta').put({
      key: `deleted-product:${id}`,
      value: JSON.stringify({ product: existing, actorId: user.id }),
    });
    await tx.objectStore('products').delete(id);
    await tx.objectStore('auditLogs').put({
      id: `audit-${crypto.randomUUID()}`, actorId: user.id, actorName: user.name, actorRole: user.role,
      action: 'delete_product', entityType: 'product', entityId: id,
      summary: `Deleted product ${existing.sku}`,
      before: { sku: existing.sku, name: existing.name.hy }, createdAt: new Date().toISOString(),
    });
    await tx.done;
  } catch (error) {
    try { tx.abort(); } catch { /* The transaction may already be aborted. */ }
    await tx.done.catch(() => undefined);
    throw error;
  }
}

export async function adminToggleProduct(id: string): Promise<AdminProduct> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const existing = await db.get('products', id);
  if (!existing) {
    throw new ApiError(404, 'NOT_FOUND', 'Product not found');
  }
  const updated: Product = {
    ...existing,
    active: !existing.active,
    version: nextVersion(existing.version),
  };
  assertProductPublishable(updated);
  const tx = db.transaction(['products', 'auditLogs'], 'readwrite');
  try {
    const current = await tx.objectStore('products').get(id);
    if (!current) throw new ApiError(404, 'NOT_FOUND', 'Product not found');
    assertExpectedVersion(toAdminProduct(current, Date.now(), [], canViewCostPrice(user.role)), existing.version ?? 1);
    await tx.objectStore('products').put(updated);
    await tx.objectStore('auditLogs').put({
      id: `audit-${crypto.randomUUID()}`, actorId: user.id, actorName: user.name, actorRole: user.role,
      action: 'toggle_product', entityType: 'product', entityId: id,
      summary: `Toggled ${existing.sku} active -> ${updated.active}`,
      before: { active: existing.active }, after: { active: updated.active },
      createdAt: new Date().toISOString(),
    });
    await tx.done;
  } catch (error) {
    try { tx.abort(); } catch { /* The transaction may already be aborted. */ }
    await tx.done.catch(() => undefined);
    throw error;
  }
  const promoRules = await db.getAll('promoRules');
  return toAdminProduct(updated, Date.now(), promoRules, canViewCostPrice(user.role));
}

export async function adminBulkToggleProducts(
  ids: string[],
  active: boolean,
): Promise<AdminProduct[]> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const promoRules = await db.getAll('promoRules');
  const canSeeCost = canViewCostPrice(user.role);
  const tx = db.transaction('products', 'readwrite');
  const updated: AdminProduct[] = [];
  const nowMs = Date.now();
  for (const id of ids) {
    const prod = await tx.store.get(id);
    if (prod) {
      const next = { ...prod, active, version: nextVersion(prod.version) };
      try { assertProductPublishable(next); } catch (error) { tx.abort(); await tx.done.catch(() => undefined); throw error; }
      await tx.store.put(next);
      updated.push(toAdminProduct(next, nowMs, promoRules, canSeeCost));
    }
  }
  await tx.done;
  await recordAuditLog(db, {
    actor: user,
    action: 'bulk_toggle_products',
    entityType: 'product',
    entityId: ids.join(','),
    summary: `Bulk set active=${active} for ${updated.length} products`,
  });
  return updated;
}

export async function adminBulkUpdateMarkup(
  ids: string[],
  markupPercent: number,
): Promise<AdminProduct[]> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin']);

  if (
    typeof markupPercent !== 'number' ||
    !Number.isFinite(markupPercent) ||
    markupPercent < 0 ||
    markupPercent > 500
  ) {
    throw new ApiError(
      400,
      'INVALID_MARKUP',
      'Markup must be between 0 and 500',
    );
  }

  const promoRules = await db.getAll('promoRules');
  const tx = db.transaction('products', 'readwrite');
  const updated: AdminProduct[] = [];
  const nowMs = Date.now();
  for (const id of ids) {
    const prod = await tx.store.get(id);
    if (prod) {
      const nextBase = computeSellingPrice(prod.cost, markupPercent);
      let nextDiscount = prod.discount;
      let nextOriginalPrice: number | undefined;
      let nextPrice = nextBase;

      if (nextDiscount) {
        const rawDiscounted = computeRawDiscountedPrice(nextBase, nextDiscount);
        if (rawDiscounted > 0 && rawDiscounted < nextBase) {
          nextOriginalPrice = nextBase;
          nextPrice = computeDiscountedPrice(nextBase, nextDiscount).price;
        } else {
          nextDiscount = undefined;
        }
      }

      const next: Product = {
        ...prod,
        markupPercent,
        price: nextPrice,
        version: nextVersion(prod.version),
      };
      if (nextOriginalPrice !== undefined) {
        next.originalPrice = nextOriginalPrice;
      } else {
        delete next.originalPrice;
      }
      if (nextDiscount) {
        next.discount = nextDiscount;
      } else {
        delete next.discount;
      }

      await tx.store.put(next);
      updated.push(toAdminProduct(next, nowMs, promoRules, canViewCostPrice(user.role)));
    }
  }
  await tx.done;
  await recordAuditLog(db, {
    actor: user,
    action: 'bulk_update_markup',
    entityType: 'product',
    entityId: ids.join(','),
    summary: `Bulk set markup=${markupPercent}% for ${updated.length} products`,
  });
  return updated;
}

export async function adminBulkDeleteProducts(ids: string[]): Promise<void> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const tx = db.transaction(['products', 'orders', 'meta', 'auditLogs', 'purchases'], 'readwrite');
  try {
    const orders = await tx.objectStore('orders').getAll();
    if (orders.some((order) => order.items.some((item) => ids.includes(item.productId)))) {
      throw new ApiError(409, 'PRODUCT_HAS_ORDERS', 'Archive products with order history');
    }
    if ((await tx.objectStore('purchases').getAll()).some((purchase) => purchase.lines.some((line) => ids.includes(line.productId)))) {
      throw new ApiError(409, 'PRODUCT_RETAIL_HISTORY', 'Archive products with purchasing history');
    }
    const deletedIds: string[] = [];
    for (const id of new Set(ids)) {
      const product = await tx.objectStore('products').get(id);
      if (!product) continue;
      await tx.objectStore('meta').put({ key: `deleted-product:${id}`, value: JSON.stringify({ product, actorId: user.id }) });
      await tx.objectStore('products').delete(id);
      deletedIds.push(id);
    }
    if (deletedIds.length) {
      await tx.objectStore('auditLogs').put({
        id: `audit-${crypto.randomUUID()}`, actorId: user.id, actorName: user.name, actorRole: user.role,
        action: 'bulk_delete_products', entityType: 'product', entityId: deletedIds.join(','),
        summary: `Bulk deleted ${deletedIds.length} products`, createdAt: new Date().toISOString(),
      });
    }
    await tx.done;
  } catch (error) {
    try { tx.abort(); } catch { /* The transaction may already be aborted. */ }
    await tx.done.catch(() => undefined);
    throw error;
  }
}

// ---------------- ADMIN DISCOUNTS ----------------

const DISCOUNT_STATUS_PRIORITY: Record<DiscountStatus, number> = {
  active: 0,
  scheduled: 1,
  inactive: 2,
  expired: 3,
};

export async function adminGetDiscounts(
  params: AdminDiscountsParams = {},
): Promise<Paginated<AdminProduct>> {
  await simulateNetwork(false);
  const { user } = await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  const [all, promoRules] = await Promise.all([
    db.getAll('products'),
    db.getAll('promoRules'),
  ]);
  const nowMs = Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  const q = params.q?.trim().toLowerCase();
  const canSeeCost = canViewCostPrice(user.role);

  const withDiscount = all
    .filter((p) => Boolean(p.discount))
    .map((p) => toAdminProduct(p, nowMs, promoRules, canSeeCost));

  const filtered = withDiscount
    .filter((p) => {
      if (params.type && params.type !== 'all' && p.discount?.type !== params.type) {
        return false;
      }
      if (
        params.status &&
        params.status !== 'all' &&
        p.discountStatus !== params.status
      ) {
        return false;
      }
      if (typeof params.active === 'boolean') {
        if (params.active && p.discountStatus !== 'active') return false;
        if (!params.active && p.discountStatus === 'active') return false;
      }
      if (params.expiringSoon) {
        const endsAt = p.discount?.endsAt ? Date.parse(p.discount.endsAt) : NaN;
        if (
          !Number.isFinite(endsAt) ||
          endsAt <= nowMs ||
          endsAt > nowMs + sevenDaysMs ||
          !p.discount?.active
        ) {
          return false;
        }
      }
      if (q) {
        const codeDigits = q.startsWith('#') ? q.slice(1).trim() : q;
        const matchesCode =
          codeDigits.length > 0 &&
          /^\d+$/.test(codeDigits) &&
          String(p.internalCode ?? '').startsWith(codeDigits);
        const hay = [p.id, p.name.hy, p.name.ru, p.sku, p.slug]
          .join(' ')
          .toLowerCase();
        if (!matchesCode && !hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const pa = a.discountStatus ? DISCOUNT_STATUS_PRIORITY[a.discountStatus] : 9;
      const pb = b.discountStatus ? DISCOUNT_STATUS_PRIORITY[b.discountStatus] : 9;
      if (pa !== pb) return pa - pb;
      const aEnd = a.discount?.endsAt ? Date.parse(a.discount.endsAt) : Infinity;
      const bEnd = b.discount?.endsAt ? Date.parse(b.discount.endsAt) : Infinity;
      if (aEnd !== bEnd) return aEnd - bEnd;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

  return paginate(filtered, params.page ?? 1, params.pageSize ?? 20);
}

export async function adminBulkToggleDiscount(
  ids: string[],
  active: boolean,
): Promise<AdminProduct[]> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const promoRules = await db.getAll('promoRules');
  const canSeeCost = canViewCostPrice(user.role);
  const tx = db.transaction('products', 'readwrite');
  const updated: AdminProduct[] = [];
  const nowMs = Date.now();

  for (const id of ids) {
    const prod = await tx.store.get(id);
    if (!prod || !prod.discount) continue;
    const baseOrig =
      prod.originalPrice && prod.originalPrice > 0
        ? prod.originalPrice
        : computeSellingPrice(prod.cost, prod.markupPercent) || prod.price;
    const nextDiscount: ProductDiscount = { ...prod.discount, active };
    const { price: nextPrice } = computeDiscountedPrice(
      baseOrig,
      nextDiscount,
      nowMs,
    );
    const next: Product = {
      ...prod,
      originalPrice: baseOrig,
      discount: nextDiscount,
      price: nextPrice,
      version: nextVersion(prod.version),
    };
    await tx.store.put(next);
    updated.push(toAdminProduct(next, nowMs, promoRules, canSeeCost));
  }

  await tx.done;
  await recordAuditLog(db, {
    actor: user,
    action: 'bulk_toggle_discount',
    entityType: 'product',
    entityId: ids.join(','),
    summary: `Bulk set discount active=${active} for ${updated.length} products`,
  });
  return updated;
}

export async function adminBulkDeleteDiscount(
  ids: string[],
): Promise<AdminProduct[]> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const promoRules = await db.getAll('promoRules');
  const canSeeCost = canViewCostPrice(user.role);
  const tx = db.transaction('products', 'readwrite');
  const updated: AdminProduct[] = [];
  const nowMs = Date.now();

  for (const id of ids) {
    const prod = await tx.store.get(id);
    if (!prod) continue;
    const resetPrice =
      prod.originalPrice && prod.originalPrice > 0
        ? prod.originalPrice
        : prod.price;
    const next: Product = {
      ...prod,
      price: resetPrice,
      version: nextVersion(prod.version),
    };
    delete next.discount;
    delete next.originalPrice;
    await tx.store.put(next);
    updated.push(toAdminProduct(next, nowMs, promoRules, canSeeCost));
  }

  await tx.done;
  await recordAuditLog(db, {
    actor: user,
    action: 'bulk_delete_discount',
    entityType: 'product',
    entityId: ids.join(','),
    summary: `Bulk removed discount for ${updated.length} products`,
  });
  return updated;
}

export async function adminGetOrderProductIds(): Promise<string[]> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  const orders = await db.getAll('orders');
  const set = new Set<string>();
  for (const order of orders) {
    for (const item of order.items) {
      set.add(item.productId);
    }
  }
  for (const purchase of await db.getAll('purchases')) {
    for (const line of purchase.lines) set.add(line.productId);
  }
  return Array.from(set);
}

// ---------------- ADMIN CATEGORIES ----------------

export async function adminCreateCategory(
  payload: CategoryPayload,
): Promise<Category> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const cleanSlug = payload.slug.trim().toLowerCase();
  const existing = await db.getFromIndex('categories', 'by-slug', cleanSlug);
  if (existing) {
    throw new ApiError(409, 'SLUG_TAKEN', 'Category slug already exists');
  }
  if (payload.parentId) {
    const parent = await db.get('categories', payload.parentId);
    if (!parent) {
      throw new ApiError(404, 'NOT_FOUND', 'Parent category not found');
    }
    if (parent.parentId !== null) {
      throw new ApiError(400, 'MAX_DEPTH', 'Max category depth is 2');
    }
  }
  const all = await db.getAll('categories');
  const siblings = all.filter((c) => c.parentId === (payload.parentId ?? null));
  const { expectedVersion: _ev, ...cleanPayload } = payload;
  const category: Category = {
    ...cleanPayload,
    id: `cat-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    slug: cleanSlug,
    name: { hy: payload.name.hy.trim(), ru: payload.name.ru.trim() },
    parentId: payload.parentId ?? null,
    image: payload.image || undefined,
    order: siblings.length,
    version: 1,
  };
  await db.put('categories', category);
  await recordAuditLog(db, {
    actor: user,
    action: 'create_category',
    entityType: 'category',
    entityId: category.id,
    summary: `Created category ${category.slug}`,
  });
  return category;
}

export async function adminUpdateCategory(
  id: string,
  payload: Partial<CategoryPayload>,
): Promise<Category> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const existing = await db.get('categories', id);
  if (!existing) {
    throw new ApiError(404, 'NOT_FOUND', 'Category not found');
  }
  assertExpectedVersion(existing, payload.expectedVersion);

  const nextSlug =
    payload.slug !== undefined ? payload.slug.trim().toLowerCase() : existing.slug;
  if (nextSlug !== existing.slug) {
    const conflict = await db.getFromIndex('categories', 'by-slug', nextSlug);
    if (conflict && conflict.id !== id) {
      throw new ApiError(409, 'SLUG_TAKEN', 'Category slug already exists');
    }
  }
  const nextParentId =
    payload.parentId !== undefined ? payload.parentId : existing.parentId;
  if (nextParentId) {
    if (nextParentId === id) {
      throw new ApiError(400, 'INVALID_PARENT', 'Category cannot be its own parent');
    }
    const parent = await db.get('categories', nextParentId);
    if (!parent) {
      throw new ApiError(404, 'NOT_FOUND', 'Parent category not found');
    }
    if (parent.parentId !== null) {
      throw new ApiError(400, 'MAX_DEPTH', 'Max category depth is 2');
    }
    const all = await db.getAll('categories');
    if (all.some((c) => c.parentId === id)) {
      throw new ApiError(400, 'MAX_DEPTH', 'Category with children cannot become a subcategory');
    }
  }
  const { expectedVersion: _ev, ...cleanPayload } = payload;
  const updated: Category = {
    ...existing,
    ...cleanPayload,
    slug: nextSlug,
    parentId: nextParentId ?? null,
    id: existing.id,
    version: nextVersion(existing.version),
  };
  await db.put('categories', updated);
  await recordAuditLog(db, {
    actor: user,
    action: 'update_category',
    entityType: 'category',
    entityId: id,
    summary: `Updated category ${updated.slug}`,
    before: { slug: existing.slug, name: existing.name },
    after: { slug: updated.slug, name: updated.name },
  });
  return updated;
}

export async function adminDeleteCategory(id: string): Promise<void> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const existing = await db.get('categories', id);
  if (!existing) {
    throw new ApiError(404, 'NOT_FOUND', 'Category not found');
  }
  const [allCategories, products] = await Promise.all([
    db.getAll('categories'),
    db.getAllFromIndex('products', 'by-category', id),
  ]);
  if (allCategories.some((c) => c.parentId === id) || products.length > 0) {
    throw new ApiError(
      400,
      'CATEGORY_IN_USE',
      'Cannot delete category with children or products',
    );
  }
  await db.delete('categories', id);
  await recordAuditLog(db, {
    actor: user,
    action: 'delete_category',
    entityType: 'category',
    entityId: id,
    summary: `Deleted category ${existing.slug}`,
  });
}

export async function adminReorderCategories(
  parentId: string | null,
  orderedIds: string[],
): Promise<Category[]> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const tx = db.transaction('categories', 'readwrite');
  for (const [idx, id] of orderedIds.entries()) {
    const cat = await tx.store.get(id);
    if (cat && cat.parentId === parentId) {
      await tx.store.put({ ...cat, order: idx, version: nextVersion(cat.version) });
    }
  }
  await tx.done;
  await recordAuditLog(db, {
    actor: user,
    action: 'reorder_categories',
    entityType: 'category',
    entityId: parentId ?? 'root',
    summary: `Reordered ${orderedIds.length} categories`,
    after: { parentId, orderedIds },
  });
  const all = await db.getAll('categories');
  return all.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

// ---------------- ADMIN BRANDS ----------------

export async function adminCreateBrand(payload: BrandPayload): Promise<Brand> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const cleanSlug = payload.slug.trim().toLowerCase();
  const existing = await db.getFromIndex('brands', 'by-slug', cleanSlug);
  if (existing) {
    throw new ApiError(409, 'SLUG_TAKEN', 'Brand slug already exists');
  }
  const brand: Brand = {
    id: `brand-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    name: payload.name.trim(),
    slug: cleanSlug,
    logo: payload.logo || undefined,
    version: 1,
  };
  await db.put('brands', brand);
  await recordAuditLog(db, {
    actor: user,
    action: 'create_brand',
    entityType: 'brand',
    entityId: brand.id,
    summary: `Created brand ${brand.name}`,
  });
  return brand;
}

export async function adminUpdateBrand(
  id: string,
  payload: Partial<BrandPayload>,
): Promise<Brand> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const existing = await db.get('brands', id);
  if (!existing) {
    throw new ApiError(404, 'NOT_FOUND', 'Brand not found');
  }
  assertExpectedVersion(existing, payload.expectedVersion);

  const nextSlug =
    payload.slug !== undefined ? payload.slug.trim().toLowerCase() : existing.slug;
  if (nextSlug !== existing.slug) {
    const conflict = await db.getFromIndex('brands', 'by-slug', nextSlug);
    if (conflict && conflict.id !== id) {
      throw new ApiError(409, 'SLUG_TAKEN', 'Brand slug already exists');
    }
  }
  const { expectedVersion: _ev, ...cleanPayload } = payload;
  const updated: Brand = {
    ...existing,
    ...cleanPayload,
    name: payload.name !== undefined ? payload.name.trim() : existing.name,
    slug: nextSlug,
    id: existing.id,
    version: nextVersion(existing.version),
  };
  await db.put('brands', updated);
  await recordAuditLog(db, {
    actor: user,
    action: 'update_brand',
    entityType: 'brand',
    entityId: id,
    summary: `Updated brand ${updated.name}`,
    before: { name: existing.name, slug: existing.slug },
    after: { name: updated.name, slug: updated.slug },
  });
  return updated;
}

export async function adminDeleteBrand(id: string): Promise<void> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const existing = await db.get('brands', id);
  if (!existing) {
    throw new ApiError(404, 'NOT_FOUND', 'Brand not found');
  }
  const products = await db.getAllFromIndex('products', 'by-brand', id);
  if (products.length > 0) {
    throw new ApiError(
      400,
      'BRAND_IN_USE',
      'Cannot delete brand with products',
    );
  }
  await db.delete('brands', id);
  await recordAuditLog(db, {
    actor: user,
    action: 'delete_brand',
    entityType: 'brand',
    entityId: id,
    summary: `Deleted brand ${existing.name}`,
  });
}

// ---------------- ADMIN ORDERS ----------------

export async function adminGetOrders(
  params: AdminOrdersParams = {},
): Promise<Paginated<Order>> {
  await simulateNetwork(false);
  const { user } = await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  const all = await db.getAll('orders');
  const q = params.q?.trim().toLowerCase();
  const codeQueryDigits = q ? (q.startsWith('#') ? q.slice(1).trim() : q) : '';
  const isCodeQuery = codeQueryDigits.length > 0 && /^\d+$/.test(codeQueryDigits);
  let productCodeById: Map<string, number> | null = null;
  if (isCodeQuery) {
    const allProducts = await db.getAll('products');
    productCodeById = new Map<string, number>();
    for (const prod of allProducts) {
      if (typeof prod.internalCode === 'number') {
        productCodeById.set(prod.id, prod.internalCode);
      }
    }
  }
  const fromMs = params.from ? new Date(params.from).getTime() : null;
  const toMs = params.to
    ? new Date(`${params.to.slice(0, 10)}T23:59:59.999Z`).getTime()
    : null;

  let promiseSettings: StoreSettings | null = null;
  if (params.lateOnly || params.atRiskOnly) {
    promiseSettings = await getOrInitSettings();
  }
  const promiseNow = new Date();

  const filtered = all
    .filter((order) => {
      if (params.status && order.status !== params.status) return false;
      if (params.payment && order.payment !== params.payment) return false;
      if (params.paymentStatus && order.paymentStatus !== params.paymentStatus) {
        return false;
      }
      if (params.lateOnly && !isPromiseOverdue(order, promiseNow, promiseSettings)) {
        return false;
      }
      if (params.atRiskOnly && !isPromiseAtRisk(order, 2, promiseNow, promiseSettings)) {
        return false;
      }
      const createdMs = new Date(order.createdAt).getTime();
      if (fromMs !== null && !Number.isNaN(fromMs) && createdMs < fromMs) {
        return false;
      }
      if (toMs !== null && !Number.isNaN(toMs) && createdMs > toMs) {
        return false;
      }
      if (q) {
        const hay = [
          order.id,
          order.customer.name,
          order.customer.phone,
          order.customer.email ?? '',
        ]
          .join(' ')
          .toLowerCase();
        const matchesItemCode =
          Boolean(productCodeById) &&
          order.items.some((item) => {
            const code = productCodeById?.get(item.productId);
            return (
              typeof code === 'number' &&
              String(code).startsWith(codeQueryDigits)
            );
          });
        if (!hay.includes(q) && !matchesItemCode) return false;
      }
      return true;
    })
    .sort((a, b) => {
      switch (params.sort) {
        case 'createdAt_asc':
          return (
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
          );
        case 'total_asc':
          return a.total - b.total;
        case 'total_desc':
          return b.total - a.total;
        case 'createdAt_desc':
        default:
          return (
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
      }
    });

  return paginate(
    filtered.map((order) => redactOrderForRole(order, user.role)),
    params.page ?? 1,
    params.pageSize ?? 20,
  );
}

export async function adminGetOrder(id: string): Promise<Order> {
  await simulateNetwork(false);
  const { user } = await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  const order = await db.get('orders', id);
  if (!order) {
    throw new ApiError(404, 'NOT_FOUND', 'Order not found');
  }
  return redactOrderForRole(order, user.role);
}

export async function adminUpdateOrderStatus(
  id: string,
  status: OrderStatus,
  note?: string,
  options?: { expectedVersion?: number; reason?: string },
): Promise<Order> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const order = await db.get('orders', id);
  if (!order) {
    throw new ApiError(404, 'NOT_FOUND', 'Order not found');
  }
  assertExpectedVersion(order, options?.expectedVersion);

  if (order.status !== status) {
    const allowed = ALLOWED_ORDER_TRANSITIONS[order.status] ?? [];
    if (!allowed.includes(status)) {
      throw new ApiError(
        400,
        'INVALID_STATUS_TRANSITION',
        `Cannot transition order from ${order.status} to ${status}`,
      );
    }
  }

  // Cancellation goes through the shared transactional helper so a stale
  // browser tab cannot silently cancel a fresh order and no path silently
  // flips a paid order to refunded.
  if (status === 'cancelled' && order.status !== 'cancelled') {
    const nowIso = new Date().toISOString();
    const tx = db.transaction(['orders', 'products', 'stockMovements', 'returns'], 'readwrite');
    const { updated: updatedOrder, products: restored } = await cancelOrderInTx({
      tx: tx as never,
      order,
      actor: user,
      reason: options?.reason ?? note ?? '',
      expectedVersion: options?.expectedVersion,
      nowIso,
    });
    await tx.done;
    await recordAuditLog(db, {
      actor: user,
      action: 'cancel_order',
      entityType: 'order',
      entityId: id,
      summary: `Cancelled order ${id} via status transition (stock restored)`,
      before: { status: order.status },
      after: { status: 'cancelled' },
    });
    await emitOrderOutboxAndNotification(db, updatedOrder, 'order_cancelled');
    for (const { prev, next } of restored.values()) {
      await processBackInStockRestock(db, next, prev.stock, next.stock, user);
    }
    return redactOrderForRole(updatedOrder, user.role);
  }

  // `returned` must go through the returns workspace so we never restock or
  // refund blindly from a bulk/status change alone.
  if (status === 'returned' && order.status !== 'returned') {
    const openReturn = (await db.getAllFromIndex('returns', 'by-order', id)).find(
      (record) => record.status === 'approved' || record.status === 'received',
    );
    if (!openReturn) {
      throw new ApiError(
        409,
        'RETURN_REVIEW_REQUIRED',
        'Return must be reviewed and received before the order can be marked returned',
        { orderId: id },
      );
    }
  }

  const nowIso = new Date().toISOString();
  const shouldRestoreStock =
    status === 'returned' &&
    order.status !== 'cancelled' &&
    order.status !== 'returned';

  const historyEntry =
    order.status !== status
      ? [
          {
            status,
            changedAt: nowIso,
            changedBy: user.name,
            changedByRole: user.role,
            ...(note ? { note } : {}),
          },
        ]
      : [];

  if (shouldRestoreStock) {
    const statusLine = `Returned by ${user.name} at ${nowIso}`;
    const mergedNote =
      note !== undefined
        ? note
        : order.note
          ? `${order.note}\n${statusLine}`
          : statusLine;
    const updatedOrder: Order = {
      ...order,
      status,
      statusHistory: [...(order.statusHistory ?? []), ...historyEntry],
      note: mergedNote,
      version: nextVersion(order.version),
    };
    const tx = db.transaction(['orders', 'products', 'stockMovements', 'returns'], 'readwrite');
    await tx.objectStore('orders').put(updatedOrder);
    const { products: restored } = await applyOutstandingRestock(
      tx as never, order, user, 'return_restore', nowIso,
    );
    await tx.done;
    await recordAuditLog(db, {
      actor: user,
      action: 'update_order_status',
      entityType: 'order',
      entityId: id,
      summary: `Order ${id}: ${order.status} -> ${status} (journal-derived restock applied)`,
      before: { status: order.status },
      after: { status },
    });
    if (order.status !== status) {
      await emitOrderOutboxAndNotification(
        db,
        updatedOrder,
        `order_${status}` as NotificationTemplateKey,
      );
    }
    for (const { prev, next } of restored.values()) {
      await processBackInStockRestock(db, next, prev.stock, next.stock, user);
    }
    return redactOrderForRole(updatedOrder, user.role);
  }

  const updated: Order = {
    ...order,
    status,
    statusHistory: [...(order.statusHistory ?? []), ...historyEntry],
    note: note !== undefined ? note : order.note,
    version: nextVersion(order.version),
  };
  await db.put('orders', updated);
  await recordAuditLog(db, {
    actor: user,
    action: 'update_order_status',
    entityType: 'order',
    entityId: id,
    summary: `Order ${id}: ${order.status} -> ${status}`,
    before: { status: order.status },
    after: { status },
  });
  if (order.status !== status) {
    await emitOrderOutboxAndNotification(
      db,
      updated,
      `order_${status}` as NotificationTemplateKey,
    );
  }
  return redactOrderForRole(updated, user.role);
}

export async function adminUpdateOrderNote(
  id: string,
  note: string,
  options?: { expectedVersion?: number },
): Promise<Order> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const order = await db.get('orders', id);
  if (!order) {
    throw new ApiError(404, 'NOT_FOUND', 'Order not found');
  }
  assertExpectedVersion(order, options?.expectedVersion);
  const cleanNote = note ? sanitizePlainText(note, 1000) || undefined : undefined;
  const updated: Order = {
    ...order,
    note: cleanNote,
    version: nextVersion(order.version),
  };
  await db.put('orders', updated);
  await recordAuditLog(db, {
    actor: user,
    action: 'update_order_note',
    entityType: 'order',
    entityId: id,
    summary: `Updated internal note on order ${id}`,
    before: { note: order.note ?? '' },
    after: { note: cleanNote ?? '' },
  });
  return redactOrderForRole(updated, user.role);
}

export async function adminAdjustOrderPromise(
  id: string,
  payload: { minDate: string; maxDate: string; reason: string },
  options?: { expectedVersion?: number },
): Promise<Order> {
  await simulateNetwork(false);
  // Managers may adjust a promise; shipping rules stay admin-only.
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const order = await db.get('orders', id);
  if (!order) {
    throw new ApiError(404, 'NOT_FOUND', 'Order not found');
  }
  assertExpectedVersion(order, options?.expectedVersion);

  const minDate = payload.minDate.trim();
  const maxDate = payload.maxDate.trim();
  if (!isValidDateKey(minDate) || !isValidDateKey(maxDate)) {
    throw new ApiError(400, 'INVALID_DATE', 'Promise dates must be YYYY-MM-DD');
  }
  if (dateKeyToUtcMs(minDate) > dateKeyToUtcMs(maxDate)) {
    throw new ApiError(400, 'INVALID_DATE', 'Promise min date is after max date');
  }
  const cleanReason = sanitizePlainText(payload.reason, 300);
  if (!cleanReason || cleanReason.length < 3) {
    throw new ApiError(400, 'REASON_REQUIRED', 'A reason is required');
  }

  const nowIso = new Date().toISOString();
  const rangeNote = formatPromiseRangeNeutral(minDate, maxDate);
  const updated: Order = {
    ...order,
    promisedMinDate: minDate,
    promisedMaxDate: maxDate,
    promisedAdjustedAt: nowIso,
    promisedAdjustmentReason: cleanReason,
    statusHistory: [
      ...(order.statusHistory ?? []),
      {
        status: order.status,
        kind: 'delivery',
        changedAt: nowIso,
        changedBy: user.name,
        changedByRole: user.role,
        note: rangeNote,
      },
    ],
    version: nextVersion(order.version),
  };
  await db.put('orders', updated);

  await recordAuditLog(db, {
    actor: user,
    action: 'adjust_order_promise',
    entityType: 'order',
    entityId: id,
    summary: `Order ${id}: promised delivery ${rangeNote} (${cleanReason})`,
    before: {
      promisedMinDate: order.promisedMinDate ?? '',
      promisedMaxDate: order.promisedMaxDate ?? '',
    },
    after: { promisedMinDate: minDate, promisedMaxDate: maxDate, reason: cleanReason },
  });

  await emitOrderOutboxAndNotification(db, updated, 'order_delivery_updated', {
    extraVars: { promisedRange: rangeNote, reason: cleanReason },
  });

  return redactOrderForRole(updated, user.role);
}

export async function adminCancelOrder(
  id: string,
  options: { reason: string; expectedVersion?: number },
): Promise<Order> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const order = await db.get('orders', id);
  if (!order) {
    throw new ApiError(404, 'NOT_FOUND', 'Order not found');
  }
  if (
    order.status === 'cancelled' ||
    order.status === 'returned' ||
    order.status === 'delivered'
  ) {
    throw new ApiError(
      400,
      'INVALID_STATUS_TRANSITION',
      `Cannot cancel order with status ${order.status}`,
    );
  }

  const nowIso = new Date().toISOString();
  const tx = db.transaction(['orders', 'products', 'stockMovements', 'returns'], 'readwrite');
  const { updated: updatedOrder, products: restored } = await cancelOrderInTx({
    tx: tx as never,
    order,
    actor: user,
    reason: options?.reason ?? '',
    expectedVersion: options?.expectedVersion,
    nowIso,
  });
  await tx.done;

  await recordAuditLog(db, {
    actor: user,
    action: 'cancel_order',
    entityType: 'order',
    entityId: id,
    summary: `Cancelled order ${id} (stock restored)`,
    before: { status: order.status },
    after: { status: 'cancelled' },
  });

  await emitOrderOutboxAndNotification(db, updatedOrder, 'order_cancelled');
  for (const { prev, next } of restored.values()) {
    await processBackInStockRestock(db, next, prev.stock, next.stock, user);
  }

  return redactOrderForRole(updatedOrder, user.role);
}

export async function adminBulkUpdateOrderStatus(
  ids: string[],
  status: OrderStatus,
  options?: { reason?: string },
): Promise<Order[]> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);

  // Returned must go through the returns workspace (per-order receipt), so a
  // bulk action never blindly restocks every line. Cancel is allowed but still
  // requires a reason and goes through the same journal-based helper.
  if (status === 'returned') {
    throw new ApiError(
      409,
      'RETURN_REVIEW_REQUIRED',
      'Bulk actions cannot mark orders returned; open each return for review',
      { orderIds: ids },
    );
  }
  if (status === 'cancelled' && !(options?.reason ?? '').trim()) {
    throw new ApiError(400, 'REASON_REQUIRED', 'A cancellation reason is required');
  }

  const orders: Order[] = [];
  for (const id of ids) {
    const order = await db.get('orders', id);
    if (!order) continue;
    if (order.status !== status) {
      const allowed: OrderStatus[] = ALLOWED_ORDER_TRANSITIONS[order.status] ?? [];
      if (!allowed.includes(status)) {
        throw new ApiError(
          400,
          'INVALID_STATUS_TRANSITION',
          `Cannot transition order ${order.id} from ${order.status} to ${status}`,
        );
      }
    }
    orders.push(order);
  }

  const nowIso = new Date().toISOString();
  const tx = db.transaction(['orders', 'products', 'stockMovements', 'returns'], 'readwrite');
  const updated: Order[] = [];
  const changedOrders: Order[] = [];
  const allRestored = new Map<string, { prev: Product; next: Product }>();

  for (const order of orders) {
    if (status === 'cancelled' && order.status !== 'cancelled' && order.status !== 'returned' && order.status !== 'delivered') {
      const { updated: next, products } = await cancelOrderInTx({
        tx: tx as never,
        order,
        actor: user,
        reason: options?.reason ?? 'Bulk cancellation',
        nowIso,
      });
      for (const [id, entry] of products) {
        // Keep the earliest `prev` and latest `next` across the batch so the
        // back-in-stock notification compares against the original snapshot.
        const existing = allRestored.get(id);
        allRestored.set(id, existing ? { prev: existing.prev, next: entry.next } : entry);
      }
      updated.push(next);
      // order.status is guaranteed to differ from the target 'cancelled'
      // because the branch above skips already-cancelled/returned/delivered.
      changedOrders.push(next);
      continue;
    }
    const statusChanged = order.status !== status;
    const historyEntry = statusChanged
      ? [
          {
            status,
            changedAt: nowIso,
            changedBy: user.name,
            changedByRole: user.role,
          },
        ]
      : [];
    const next: Order = {
      ...order,
      status,
      statusHistory: [...(order.statusHistory ?? []), ...historyEntry],
      version: nextVersion(order.version),
    };
    await tx.objectStore('orders').put(next);
    updated.push(next);
    if (statusChanged) changedOrders.push(next);
  }
  await tx.done;

  await recordAuditLog(db, {
    actor: user,
    action: 'bulk_update_order_status',
    entityType: 'order',
    entityId: ids.join(','),
    summary: `Bulk updated ${updated.length} orders -> ${status}`,
  });

  for (const ord of changedOrders) {
    await emitOrderOutboxAndNotification(
      db,
      ord,
      `order_${status}` as NotificationTemplateKey,
    );
  }
  for (const { prev, next } of allRestored.values()) {
    await processBackInStockRestock(db, next, prev.stock, next.stock, user);
  }

  return updated;
}

// ---------------- ADMIN USERS ----------------

export async function adminGetUsers(
  params: AdminUsersParams = {},
): Promise<Paginated<User>> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin']);
  const db = await getDb();
  const all = await db.getAll('users');
  const q = params.q?.trim().toLowerCase();

  const filtered = all
    .map(stripPassword)
    .filter((u) => {
      if (params.role && u.role !== params.role) return false;
      if (params.status === 'active' && u.blocked) return false;
      if (params.status === 'blocked' && !u.blocked) return false;
      if (q) {
        const hay = `${u.name} ${u.email} ${u.phone}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );

  return paginate(filtered, params.page ?? 1, params.pageSize ?? 20);
}

export async function adminGetUserOrderCounts(): Promise<Record<string, number>> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin']);
  const db = await getDb();
  const [users, orders] = await Promise.all([
    db.getAll('users'),
    db.getAll('orders'),
  ]);
  const counts: Record<string, number> = {};
  for (const user of users) {
    counts[user.id] = orders.filter((o) => isOrderOwnedByUser(o, user)).length;
  }
  return counts;
}

export async function adminUpdateUserRole(
  id: string,
  role: UserRole,
): Promise<User> {
  await simulateNetwork(false);
  const { db, user: currentUser } = await requireAuthorizedSession(['admin']);

  if (id === currentUser.id) {
    throw new ApiError(400, 'SELF_ACTION', 'Cannot change your own role');
  }

  const target = await db.get('users', id);
  if (!target) {
    throw new ApiError(404, 'NOT_FOUND', 'User not found');
  }

  if (target.role === 'admin' && role !== 'admin') {
    const allUsers = await db.getAll('users');
    const otherActiveAdmins = allUsers.filter(
      (u) => u.id !== id && u.role === 'admin' && !u.blocked,
    );
    if (otherActiveAdmins.length === 0) {
      throw new ApiError(400, 'LAST_ADMIN', 'Cannot demote the last active admin');
    }
  }

  const updated: StoredUser = { ...target, role };
  await db.put('users', updated);
  await recordAuditLog(db, {
    actor: currentUser,
    action: 'update_user_role',
    entityType: 'user',
    entityId: id,
    summary: `Changed role of ${target.email}: ${target.role} -> ${role}`,
    before: { role: target.role },
    after: { role },
  });
  return stripPassword(updated);
}

export async function adminToggleUserBlock(
  id: string,
  blocked: boolean,
): Promise<User> {
  await simulateNetwork(false);
  const { db, user: currentUser } = await requireAuthorizedSession(['admin']);

  if (id === currentUser.id) {
    throw new ApiError(400, 'SELF_ACTION', 'Cannot block yourself');
  }

  const target = await db.get('users', id);
  if (!target) {
    throw new ApiError(404, 'NOT_FOUND', 'User not found');
  }

  if (blocked && target.role === 'admin') {
    const allUsers = await db.getAll('users');
    const otherActiveAdmins = allUsers.filter(
      (u) => u.id !== id && u.role === 'admin' && !u.blocked,
    );
    if (otherActiveAdmins.length === 0) {
      throw new ApiError(400, 'LAST_ADMIN', 'Cannot block the last active admin');
    }
  }

  const updated: StoredUser = { ...target, blocked };
  const userSessions = blocked
    ? await db.getAllFromIndex('sessions', 'by-user', id)
    : [];

  const tx = db.transaction(['users', 'sessions'], 'readwrite');
  await tx.objectStore('users').put(updated);
  for (const s of userSessions) {
    await tx.objectStore('sessions').delete(s.token);
  }
  await tx.done;

  await recordAuditLog(db, {
    actor: currentUser,
    action: blocked ? 'block_user' : 'unblock_user',
    entityType: 'user',
    entityId: id,
    summary: `${blocked ? 'Blocked' : 'Unblocked'} user ${target.email}`,
  });

  return stripPassword(updated);
}

export async function adminDeleteUser(id: string): Promise<void> {
  await simulateNetwork(false);
  const { db, user: currentUser } = await requireAuthorizedSession(['admin']);

  if (id === currentUser.id) {
    throw new ApiError(400, 'SELF_ACTION', 'Cannot delete yourself');
  }

  const target = await db.get('users', id);
  if (!target) {
    throw new ApiError(404, 'NOT_FOUND', 'User not found');
  }

  if (target.role === 'admin') {
    const allUsers = await db.getAll('users');
    const otherActiveAdmins = allUsers.filter(
      (u) => u.id !== id && u.role === 'admin' && !u.blocked,
    );
    if (otherActiveAdmins.length === 0) {
      throw new ApiError(400, 'LAST_ADMIN', 'Cannot delete the last active admin');
    }
  }

  const [sessions, addresses] = await Promise.all([
    db.getAllFromIndex('sessions', 'by-user', id),
    db.getAllFromIndex('addresses', 'by-user', id),
  ]);

  const tx = db.transaction(['users', 'sessions', 'addresses'], 'readwrite');
  await tx.objectStore('users').delete(id);
  for (const s of sessions) {
    await tx.objectStore('sessions').delete(s.token);
  }
  for (const a of addresses) {
    await tx.objectStore('addresses').delete(a.id);
  }
  await tx.done;

  await recordAuditLog(db, {
    actor: currentUser,
    action: 'delete_user',
    entityType: 'user',
    entityId: id,
    summary: `Deleted user ${target.email}`,
  });
}

export async function adminUpdateUserNote(
  id: string,
  adminNote: string,
): Promise<User> {
  await simulateNetwork(false);
  const { db, user: currentUser } = await requireAuthorizedSession(['admin']);
  const target = await db.get('users', id);
  if (!target) {
    throw new ApiError(404, 'NOT_FOUND', 'User not found');
  }
  const cleanNote = adminNote.trim() || undefined;
  const updated: StoredUser = { ...target, adminNote: cleanNote };
  await db.put('users', updated);
  await recordAuditLog(db, {
    actor: currentUser,
    action: 'update_user_note',
    entityType: 'user',
    entityId: id,
    summary: `Updated internal note for ${target.email}`,
    before: { adminNote: target.adminNote ?? '' },
    after: { adminNote: cleanNote ?? '' },
  });
  return stripPassword(updated);
}

// ---------------- ADMIN COUPONS ----------------

export async function adminGetCoupons(): Promise<Coupon[]> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  return db.getAll('coupons');
}

export async function adminGetCouponUsage(): Promise<Record<string, number>> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  const orders = await db.getAll('orders');
  const counts: Record<string, number> = {};
  for (const order of orders) {
    if (order.couponCode) {
      const code = order.couponCode.trim().toUpperCase();
      counts[code] = (counts[code] ?? 0) + 1;
    }
  }
  return counts;
}

export async function adminCreateCoupon(
  payload: CouponPayload,
): Promise<Coupon> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const code = payload.code.trim().toUpperCase();
  const existing = await db.getFromIndex('coupons', 'by-code', code);
  if (existing) {
    throw new ApiError(409, 'COUPON_EXISTS', 'Coupon code already exists');
  }
  if (payload.startsAt && payload.expiresAt) {
    const startMs = Date.parse(payload.startsAt);
    const endMs = Date.parse(payload.expiresAt);
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs <= startMs) {
      throw new ApiError(
        400,
        'INVALID_COUPON_DATES',
        'Expiration date must be after start date',
      );
    }
  }
  const { expectedVersion: _ev, ...cleanPayload } = payload;
  const coupon: Coupon = {
    ...cleanPayload,
    code,
    version: 1,
    id: `cpn-${Date.now()}-${generateSalt().slice(0, 4)}`,
  };
  await db.put('coupons', coupon);
  await recordAuditLog(db, {
    actor: user,
    action: 'create_coupon',
    entityType: 'coupon',
    entityId: coupon.id,
    summary: `Created coupon ${coupon.code}`,
  });
  return coupon;
}

export async function adminUpdateCoupon(
  id: string,
  payload: Partial<CouponPayload>,
): Promise<Coupon> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const existing = await db.get('coupons', id);
  if (!existing) {
    throw new ApiError(404, 'NOT_FOUND', 'Coupon not found');
  }
  assertExpectedVersion(existing, payload.expectedVersion);

  const nextCode = payload.code
    ? payload.code.trim().toUpperCase()
    : existing.code;
  if (nextCode !== existing.code) {
    const conflict = await db.getFromIndex('coupons', 'by-code', nextCode);
    if (conflict && conflict.id !== id) {
      throw new ApiError(409, 'COUPON_EXISTS', 'Coupon code already exists');
    }
  }
  const nextStartsAt =
    payload.startsAt !== undefined ? payload.startsAt : existing.startsAt;
  const nextExpiresAt =
    payload.expiresAt !== undefined ? payload.expiresAt : existing.expiresAt;
  if (nextStartsAt && nextExpiresAt) {
    const startMs = Date.parse(nextStartsAt);
    const endMs = Date.parse(nextExpiresAt);
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs <= startMs) {
      throw new ApiError(
        400,
        'INVALID_COUPON_DATES',
        'Expiration date must be after start date',
      );
    }
  }
  const { expectedVersion: _ev, ...cleanPayload } = payload;
  const updated: Coupon = {
    ...existing,
    ...cleanPayload,
    code: nextCode,
    id: existing.id,
    version: nextVersion(existing.version),
  };
  await db.put('coupons', updated);
  await recordAuditLog(db, {
    actor: user,
    action: 'update_coupon',
    entityType: 'coupon',
    entityId: id,
    summary: `Updated coupon ${updated.code}`,
    before: { code: existing.code, active: existing.active, value: existing.value },
    after: { code: updated.code, active: updated.active, value: updated.value },
  });
  return updated;
}

export async function adminDeleteCoupon(id: string): Promise<void> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const existing = await db.get('coupons', id);
  await db.delete('coupons', id);
  await recordAuditLog(db, {
    actor: user,
    action: 'delete_coupon',
    entityType: 'coupon',
    entityId: id,
    summary: `Deleted coupon ${existing?.code ?? id}`,
  });
}

// ---------------- ADMIN STATS ----------------

export async function adminGetStats(
  period: AdminStatsPeriod = 30,
): Promise<AdminStats> {
  await simulateNetwork(false);
  const { user } = await requireAuthorizedSession(['admin', 'manager']);
  const canSeeCost = canViewCostPrice(user.role);
  const db = await getDb();
  const [
    orders,
    products,
    users,
    reviews,
    callbacks,
    settings,
    promoRules,
    categories,
    outbox,
    chatConversations,
    auditLogs,
  ] = await Promise.all([
    db.getAll('orders'),
    db.getAll('products'),
    db.getAll('users'),
    db.getAll('reviews'),
    db.getAll('callbacks'),
    getOrInitSettings(),
    db.getAll('promoRules'),
    db.getAll('categories'),
    db.getAll('outbox'),
    db.getAll('chatConversations'),
    db.getAll('auditLogs'),
  ]);

  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  // Compare store-calendar keys, not browser-local midnights or UTC order dates.
  const range = resolveFinancePeriod(period, now, settings);
  const rangeStartMs = range.fromMs;
  const rangeEndMs = range.toMs;
  const prevStartMs = range.prevFromMs;
  const bucketCount = range.days;
  if (bucketCount > 3660) throw new ApiError(400, 'INVALID_RANGE', 'Date range is too large');

  const isInRange = (iso: string, start: number, end: number) => {
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return false;
    const keyMs = dateKeyToUtcMs(getStoreDateKey(date, settings));
    return keyMs >= start && keyMs <= end;
  };

  const currentAllOrders = orders.filter((o) =>
    isInRange(o.createdAt, rangeStartMs, rangeEndMs),
  );
  const currentOrders = currentAllOrders.filter(
    (o) => o.status !== 'cancelled' && o.status !== 'returned',
  );

  const prevOrders = orders.filter(
    (o) =>
      o.status !== 'cancelled' &&
      o.status !== 'returned' &&
      isInRange(o.createdAt, prevStartMs, rangeStartMs - 1),
  );

  const revenue30d = currentOrders.reduce((sum, o) => sum + o.total, 0);
  const revenue30dPrev = prevOrders.reduce((sum, o) => sum + o.total, 0);
  const aov =
    currentOrders.length > 0 ? Math.round(revenue30d / currentOrders.length) : 0;
  const aovPrev =
    prevOrders.length > 0 ? Math.round(revenue30dPrev / prevOrders.length) : 0;

  const paidOrdersRate =
    currentOrders.length > 0
      ? Math.round(
          (currentOrders.filter((o) => o.paymentStatus === 'paid').length /
            currentOrders.length) *
            1000,
        ) / 10
      : 0;
  const fulfillmentRate =
    currentAllOrders.length > 0
      ? Math.round(
          (currentAllOrders.filter((o) => o.status === 'delivered').length /
            currentAllOrders.length) *
            1000,
        ) / 10
      : 0;
  const customerOrderCounts = new Map<string, number>();
  for (const o of currentOrders) {
    const key = o.userId || normalizePhoneDigits(o.customer.phone);
    if (key) customerOrderCounts.set(key, (customerOrderCounts.get(key) ?? 0) + 1);
  }
  const uniqueCustomerCount = customerOrderCounts.size;
  const repeatCustomersCount = Array.from(customerOrderCounts.values()).filter(
    (c) => c >= 2,
  ).length;
  const repeatCustomersRate =
    uniqueCustomerCount > 0
      ? Math.round((repeatCustomersCount / uniqueCustomerCount) * 1000) / 10
      : 0;

  const dailyBuckets = new Map<string, { revenue: number; orders: number }>();
  for (let d = bucketCount - 1; d >= 0; d--) {
    const day = new Date(rangeEndMs - d * dayMs).toISOString().slice(0, 10);
    dailyBuckets.set(day, { revenue: 0, orders: 0 });
  }

  for (const order of currentOrders) {
    const dayKey = getStoreDateKey(new Date(order.createdAt), settings);
    const bucket = dailyBuckets.get(dayKey);
    if (bucket) {
      bucket.revenue += order.total;
      bucket.orders += 1;
    }
  }

  const chart = Array.from(dailyBuckets.entries()).map(([date, val]) => ({
    date,
    revenue: val.revenue,
    orders: val.orders,
  }));

  const defaultThreshold = settings.defaultLowStockThreshold ?? 3;
  const activeProductList = products.filter((p) => p.active && !p.archivedAt);
  const activeProducts = activeProductList.length;
  const inactiveProducts = products.length - activeProducts;
  const lowStockList = products
    .filter((p) => !p.archivedAt && p.stock <= (p.lowStockThreshold ?? defaultThreshold))
    .sort((a, b) => a.stock - b.stock);

  const avgMarginPercent =
    canSeeCost && activeProductList.length > 0
      ? Math.round(
          (activeProductList.reduce((sum, p) => {
            const resolved = resolveProductPricing(p, now, promoRules);
            const { marginPercent } = computeMargin(resolved.price, p.cost);
            return sum + marginPercent;
          }, 0) /
            activeProductList.length) *
            10,
        ) / 10
      : 0;

  const newUsersThisMonth = users.filter((u) =>
    isInRange(u.createdAt, rangeStartMs, rangeEndMs),
  ).length;

  const productById = new Map(products.map((p) => [p.id, p]));
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const productSalesMap = new Map<
    string,
    {
      productId: string;
      name: Product['name'];
      sku: string;
      unitsSold: number;
      revenue: number;
    }
  >();
  const categorySalesMap = new Map<
    string,
    {
      categoryId: string;
      name: Category['name'];
      unitsSold: number;
      revenue: number;
    }
  >();

  for (const order of currentOrders) {
    for (const item of order.items) {
      const prod = productById.get(item.productId);
      const lineRev = item.price * item.qty;
      const existing = productSalesMap.get(item.productId);
      if (existing) {
        existing.unitsSold += item.qty;
        existing.revenue += lineRev;
      } else {
        productSalesMap.set(item.productId, {
          productId: item.productId,
          name: item.name,
          sku: prod?.sku ?? item.productId,
          unitsSold: item.qty,
          revenue: lineRev,
        });
      }
      if (prod?.categoryId) {
        const cat = categoryById.get(prod.categoryId);
        if (cat) {
          const existingCat = categorySalesMap.get(cat.id);
          if (existingCat) {
            existingCat.unitsSold += item.qty;
            existingCat.revenue += lineRev;
          } else {
            categorySalesMap.set(cat.id, {
              categoryId: cat.id,
              name: cat.name,
              unitsSold: item.qty,
              revenue: lineRev,
            });
          }
        }
      }
    }
  }

  const topProducts = Array.from(productSalesMap.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 5);
  const topCategories = Array.from(categorySalesMap.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 5);

  const recentPendingOrders = orders
    .filter((o) => o.status === 'new' || o.status === 'confirmed')
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    )
    .slice(0, 5);

  const recentAuditLogs = (user.role === 'admin' ? [...auditLogs] : [])
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    )
    .slice(0, 8);

  const pendingReviews = reviews.filter((r) => r.status === 'pending').length;
  const pendingCallbacks = callbacks.filter((c) => c.status === 'pending').length;
  const unreadChats = chatConversations.filter((c) => c.unreadByAdmin > 0).length;
  const queuedOutbox = outbox.filter((m) => m.status === 'queued').length;
  const failedOutbox = outbox.filter((m) => m.status === 'failed').length;

  const nowKey = getStoreDateKey(new Date(), settings);
  const ordersAtRisk = orders.filter(
    (o) =>
      o.promisedMaxDate !== undefined &&
      o.promisedMaxDate < nowKey &&
      o.status !== 'delivered' &&
      o.status !== 'cancelled' &&
      o.status !== 'returned',
  ).length;

  return {
    periodDays: period,
    revenue30d,
    revenue30dPrev,
    orders30d: currentOrders.length,
    orders30dPrev: prevOrders.length,
    aov,
    aovPrev,
    conversionProxy: {
      paidOrdersRate,
      repeatCustomersRate,
      fulfillmentRate,
    },
    products: {
      total: products.length,
      active: activeProducts,
      inactive: inactiveProducts,
      lowStock: lowStockList.length,
    },
    users: {
      total: users.length,
      newThisMonth: newUsersThisMonth,
    },
    pendingReviews,
    pendingCallbacks,
    ordersAtRisk,
    unreadChats,
    queuedOutbox,
    failedOutbox,
    avgMarginPercent,
    chart,
    topProducts,
    topCategories,
    recentPendingOrders: recentPendingOrders.map((order) => redactOrderForRole(order, user.role)),
    recentAuditLogs,
    lowStockProducts: lowStockList
      .slice(0, 8)
      .map((p) => toAdminProduct(p, now, promoRules, canSeeCost)),
  };
}

export { adminRunProductOperation, adminSuggestProductSku } from './productOperations';
export * from './mockApiExtensions';
export * from './mockApiCommunication';
export * from './mockApiContent';
export * from './mockApiFinance';
