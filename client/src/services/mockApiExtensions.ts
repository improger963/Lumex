import {
  computeSellingPrice,
  resolveProductPricing,
  roundTo10,
} from '../lib/pricing';
import { resolveDeliverySettings } from '../lib/delivery';
import { adminRunProductOperation, applyProductBulkPatch } from './productOperations';
import { getOrCreateVisitorId, sanitizePlainText } from '../lib/notifications';
import { canViewCostPrice } from '../lib/permissions';
import { buildSearchSuggestions } from '../lib/search';
import { getCategoryStudioImage } from '../lib/studioImages';
import { useAuthStore } from '../store/authStore';
import { useUiStore } from '../store/uiStore';
import { generateSalt, hashPassword, timingSafeEqual } from './crypto';
import { DB_VERSION, getDb } from './db';
import { RETAIL_STORES, validateRetailBackup } from './retailBackup';
import { adminCommitInventory } from './mockApiInventory';
import { getWholesaleTierForUser } from './mockApiCustomers';
import type { OperationInput } from './types';
import {
  emitOrderOutboxAndNotification,
  enqueueOutboxNotifications,
  processBackInStockRestock,
} from './mockApiCommunication';
import {
  assertExpectedVersion,
  buildStockMovementEntry,
  isOrderOwnedByUser,
  nextVersion,
  normalizePhoneDigits,
  paginate,
  recordAuditLog,
  requireAuthorizedSession,
  requireSession,
  simulateNetwork,
  stripPassword,
  toAdminProduct,
} from './mockApiCore';
import {
  ApiError,
  type AdminGlobalSearchResult,
  type AdminProduct,
  type AuditLogEntry,
  type BackInStockSubscription,
  type CallbackRequest,
  type CartValidationLineIssue,
  type CreateReviewPayload,
  type CsvImportRowError,
  type CsvImportValidationResult,
  type DatabaseBackupPayload,
  type DayRange,
  type Locale,
  type NewsletterSubscription,
  type Order,
  type Paginated,
  type PaymentStatus,
  type Product,
  type ProductAvailabilityType,
  type ProductDiscount,
  type ProductPayload,
  type ProductReview,
  type ProductReviewStatus,
  type PromoRule,
  type PromoRulePayload,
  type PublicProduct,
  type StockMovement,
  type StockMovementReason,
} from './types';

// ---------------- CART VALIDATION ----------------

export async function validateCartLines(
  lines: {
    productId: string;
    variantId?: string;
    qty: number;
    expectedPrice?: number;
  }[],
): Promise<{ issues: CartValidationLineIssue[]; products: PublicProduct[] }> {
  await simulateNetwork(false);
  const db = await getDb();
  const [promoRules, allCategories, allBrands, settings] = await Promise.all([
    db.getAll('promoRules'),
    db.getAll('categories'),
    db.getAll('brands'),
    db.get('settings', 'default'),
  ]);
  void allCategories;
  void allBrands;
  // The cart must judge stock with the same policy the delivery promise and the
  // order API use, otherwise a pre-orderable line is announced as buyable and
  // then blocked at checkout.
  const { allowOnOrderPurchases } = resolveDeliverySettings(settings);
  const nowMs = Date.now();
  // Run C: compare against the same tiered unit price the storefront shows, so
  // a wholesale shopper's expectedPrice (already tier-adjusted on the client)
  // is not flagged as changed. The returned public products stay at base price;
  // the client re-applies the tier when rendering, so nothing is doubled.
  const cartTier = await getWholesaleTierForUser(
    useAuthStore.getState().user?.id,
    settings ?? {},
  );
  const issues: CartValidationLineIssue[] = [];
  const loadedProducts: PublicProduct[] = [];
  const seenIds = new Set<string>();

  for (const line of lines) {
    const prod = await db.get('products', line.productId);
    if (!prod || !prod.active) {
      issues.push({
        productId: line.productId,
        variantId: line.variantId,
        type: 'unavailable',
        requestedQty: line.qty,
        availableStock: 0,
      });
      continue;
    }

    const resolved = resolveProductPricing(prod, nowMs, promoRules);
    const variant = line.variantId
      ? prod.variants?.find((v) => v.id === line.variantId)
      : undefined;
    const pricedForCart = cartTier
      ? resolveProductPricing(prod, nowMs, promoRules, { ...cartTier, qty: line.qty })
      : resolved;
    const currentPrice = Math.max(
      10,
      pricedForCart.price + (variant?.priceDelta ?? 0),
    );
    const availableStock = variant?.stock ?? prod.stock;
    const purchasable =
      prod.availabilityType !== 'discontinued' &&
      (availableStock > 0 || allowOnOrderPurchases);

    if (!seenIds.has(prod.id)) {
      seenIds.add(prod.id);
      const {
        cost: _c,
        markupPercent: _m,
        internalCode: _i,
        discountStatus: _ds,
        discountPercent: _dp,
        ...pub
      } = resolved;
      loadedProducts.push(pub);
    }

    if (!purchasable) {
      issues.push({
        productId: prod.id,
        variantId: line.variantId,
        type: 'out_of_stock',
        currentPrice,
        requestedQty: line.qty,
        availableStock: Math.max(0, availableStock),
      });
    } else if (availableStock < line.qty && !allowOnOrderPurchases) {
      issues.push({
        productId: prod.id,
        variantId: line.variantId,
        type: 'qty_reduced',
        currentPrice,
        requestedQty: line.qty,
        availableStock,
      });
    }

    if (
      typeof line.expectedPrice === 'number' &&
      line.expectedPrice > 0 &&
      line.expectedPrice !== currentPrice &&
      purchasable
    ) {
      issues.push({
        productId: prod.id,
        variantId: line.variantId,
        type: 'price_changed',
        previousPrice: line.expectedPrice,
        currentPrice,
        requestedQty: line.qty,
        availableStock,
      });
    }
  }

  return { issues, products: loadedProducts };
}

// ---------------- SMART SEARCH SUGGESTIONS ----------------

export async function getSearchSuggestions(query: string): Promise<{
  products: PublicProduct[];
  categories: { id: string; slug: string; name: { hy: string; ru: string } }[];
  brands: { id: string; slug: string; name: string }[];
}> {
  await simulateNetwork(false);
  const q = query.trim();
  if (!q) return { products: [], categories: [], brands: [] };
  const db = await getDb();
  const [products, categories, brands, promoRules] = await Promise.all([
    db.getAll('products'),
    db.getAll('categories'),
    db.getAll('brands'),
    db.getAll('promoRules'),
  ]);
  const nowMs = Date.now();
  const res = buildSearchSuggestions({
    query: q,
    products,
    categories,
    brands,
  });
  return {
    products: res.products.map((p) => {
      const resolved = resolveProductPricing(p, nowMs, promoRules);
      const {
        cost: _c,
        markupPercent: _m,
        internalCode: _i,
        discountStatus: _ds,
        discountPercent: _dp,
        ...pub
      } = resolved;
      return pub;
    }),
    categories: res.categories.map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
    })),
    brands: res.brands.map((b) => ({
      id: b.id,
      slug: b.slug,
      name: b.name,
    })),
  };
}

// ---------------- ACCOUNT DELETE ----------------

export async function deleteMyAccount(password: string): Promise<{ ok: true }> {
  await simulateNetwork(false);
  const { db, user } = await requireSession();

  const currentHash = await hashPassword(password, user.passwordSalt ?? '');
  if (!timingSafeEqual(currentHash, user.passwordHash ?? '')) {
    throw new ApiError(400, 'WRONG_PASSWORD', 'Current password is incorrect');
  }

  if (user.role === 'admin') {
    const allUsers = await db.getAll('users');
    const otherAdmins = allUsers.filter(
      (u) => u.id !== user.id && u.role === 'admin' && !u.blocked,
    );
    if (otherAdmins.length === 0) {
      throw new ApiError(400, 'LAST_ADMIN', 'Cannot delete last active admin');
    }
  }

  const [sessions, addresses, wishlistEntries] = await Promise.all([
    db.getAllFromIndex('sessions', 'by-user', user.id),
    db.getAllFromIndex('addresses', 'by-user', user.id),
    db.getAllFromIndex('wishlist', 'by-user', user.id),
  ]);

  const tx = db.transaction(
    ['users', 'sessions', 'addresses', 'wishlist'],
    'readwrite',
  );
  await tx.objectStore('users').delete(user.id);
  for (const s of sessions) await tx.objectStore('sessions').delete(s.token);
  for (const a of addresses) await tx.objectStore('addresses').delete(a.id);
  for (const w of wishlistEntries) await tx.objectStore('wishlist').delete(w.id);
  await tx.done;

  useAuthStore.getState().logout();
  return { ok: true };
}

// ---------------- WISHLIST ----------------

async function assertWishlistAccess(ownerKey: string): Promise<void> {
  if (!ownerKey.startsWith('user:')) return;
  const targetUserId = ownerKey.slice('user:'.length);
  const { user } = await requireSession();
  if (user.id !== targetUserId && user.role !== 'admin') {
    throw new ApiError(403, 'FORBIDDEN', 'Wishlist access denied');
  }
}

export async function getWishlist(ownerKey: string): Promise<string[]> {
  await simulateNetwork(false);
  await assertWishlistAccess(ownerKey);
  const db = await getDb();
  const rows = await db.getAllFromIndex('wishlist', 'by-owner', ownerKey);
  return rows
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    )
    .map((r) => r.productId);
}

export async function toggleWishlist(
  ownerKey: string,
  productId: string,
  userId?: string,
): Promise<{ added: boolean; items: string[] }> {
  await simulateNetwork(false);
  await assertWishlistAccess(ownerKey);
  const db = await getDb();
  const id = `${ownerKey}:${productId}`;
  const existing = await db.get('wishlist', id);
  let added = false;
  if (existing) {
    await db.delete('wishlist', id);
  } else {
    await db.put('wishlist', {
      id,
      ownerKey,
      ...(userId ? { userId } : {}),
      productId,
      createdAt: new Date().toISOString(),
    });
    added = true;
  }
  const rows = await db.getAllFromIndex('wishlist', 'by-owner', ownerKey);
  return {
    added,
    items: rows.map((r) => r.productId),
  };
}

export async function mergeWishlist(
  guestOwnerKey: string,
  userId: string,
): Promise<string[]> {
  await simulateNetwork(false);
  const { db, user } = await requireSession();
  if (user.id !== userId && user.role !== 'admin') {
    throw new ApiError(403, 'FORBIDDEN', 'Wishlist merge access denied');
  }
  const userOwnerKey = `user:${userId}`;
  const guestRows = await db.getAllFromIndex(
    'wishlist',
    'by-owner',
    guestOwnerKey,
  );
  const tx = db.transaction('wishlist', 'readwrite');
  for (const row of guestRows) {
    const targetId = `${userOwnerKey}:${row.productId}`;
    const already = await tx.store.get(targetId);
    if (!already) {
      await tx.store.put({
        id: targetId,
        ownerKey: userOwnerKey,
        userId,
        productId: row.productId,
        createdAt: row.createdAt,
      });
    }
    await tx.store.delete(row.id);
  }
  await tx.done;
  const finalRows = await db.getAllFromIndex(
    'wishlist',
    'by-owner',
    userOwnerKey,
  );
  return finalRows.map((r) => r.productId);
}

// ---------------- REVIEWS & RATINGS ----------------

async function refreshProductRating(
  db: Awaited<ReturnType<typeof getDb>>,
  productId: string,
) {
  const prod = await db.get('products', productId);
  if (!prod) return;
  const reviews = await db.getAllFromIndex('reviews', 'by-product', productId);
  const approved = reviews.filter((r) => r.status === 'approved');
  const reviewCount = approved.length;
  const ratingAvg =
    reviewCount > 0
      ? Math.round(
          (approved.reduce((sum, r) => sum + r.rating, 0) / reviewCount) * 10,
        ) / 10
      : 0;
  await db.put('products', {
    ...prod,
    reviewCount,
    ratingAvg,
  });
}

export async function getProductReviews(
  productId: string,
): Promise<ProductReview[]> {
  await simulateNetwork(false);
  const db = await getDb();
  const rows = await db.getAllFromIndex('reviews', 'by-product', productId);
  return rows
    .filter((r) => r.status === 'approved')
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
}

export async function createProductReview(
  payload: CreateReviewPayload,
): Promise<ProductReview> {
  await simulateNetwork(false);
  const { db, user } = await requireSession();

  const existing = await db.getAllFromIndex(
    'reviews',
    'by-product',
    payload.productId,
  );
  if (existing.some((r) => r.userId === user.id)) {
    throw new ApiError(
      409,
      'REVIEW_EXISTS',
      'You already reviewed this product',
    );
  }

  const allOrders = await db.getAll('orders');
  const verifiedPurchase = allOrders.some(
    (o) =>
      isOrderOwnedByUser(o, user) &&
      o.status !== 'cancelled' &&
      o.status !== 'returned' &&
      o.items.some((i) => i.productId === payload.productId),
  );

  const review: ProductReview = {
    id: `rev-${Date.now()}-${generateSalt().slice(0, 6)}`,
    productId: payload.productId,
    userId: user.id,
    userName: user.name,
    rating: payload.rating,
    title: payload.title ? sanitizePlainText(payload.title, 150) || undefined : undefined,
    comment: sanitizePlainText(payload.comment, 2000),
    verifiedPurchase,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };

  await db.put('reviews', review);
  return review;
}

export async function adminGetReviews(): Promise<ProductReview[]> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  const all = await db.getAll('reviews');
  return all.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

export async function adminModerateReview(
  id: string,
  status: ProductReviewStatus,
): Promise<ProductReview> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const existing = await db.get('reviews', id);
  if (!existing) {
    throw new ApiError(404, 'NOT_FOUND', 'Review not found');
  }
  const updated: ProductReview = { ...existing, status };
  await db.put('reviews', updated);
  await refreshProductRating(db, existing.productId);
  await recordAuditLog(db, {
    actor: user,
    action: 'moderate_review',
    entityType: 'review',
    entityId: id,
    summary: `Review ${id} status -> ${status}`,
    before: { status: existing.status },
    after: { status },
  });
  return updated;
}

// ---------------- PAYMENT SIMULATION & UPDATES ----------------

export async function simulateOrderPayment(
  orderId: string,
  outcome: 'paid' | 'failed',
  phone?: string,
): Promise<Order> {
  await simulateNetwork(false);
  const db = await getDb();
  const order = await db.get('orders', orderId.trim().toUpperCase());
  if (!order) {
    throw new ApiError(404, 'NOT_FOUND', 'Order not found');
  }
  const currentUser = useAuthStore.getState().user;
  const phoneMatches =
    phone &&
    normalizePhoneDigits(order.customer.phone) === normalizePhoneDigits(phone);
  const userMatches = currentUser && isOrderOwnedByUser(order, currentUser);
  if (!phoneMatches && !userMatches) {
    throw new ApiError(403, 'FORBIDDEN', 'Order verification mismatch');
  }
  const updated: Order = {
    ...order,
    paymentStatus: outcome === 'paid' ? 'paid' : 'unpaid',
    note:
      outcome === 'paid'
        ? order.note
          ? `${order.note}\n[Online payment confirmed via ${order.payment}]`
          : `[Online payment confirmed via ${order.payment}]`
        : order.note,
    version: nextVersion(order.version),
  };
  await db.put('orders', updated);
  if (outcome === 'paid' && order.paymentStatus !== 'paid') {
    await emitOrderOutboxAndNotification(db, updated, 'payment_received');
  }
  return updated;
}

export async function adminUpdateOrderPaymentStatus(
  id: string,
  paymentStatus: PaymentStatus,
  options?: { expectedVersion?: number },
): Promise<Order> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const order = await db.get('orders', id);
  if (!order) {
    throw new ApiError(404, 'NOT_FOUND', 'Order not found');
  }
  assertExpectedVersion(order, options?.expectedVersion);
  const updated: Order = {
    ...order,
    paymentStatus,
    version: nextVersion(order.version),
  };
  await db.put('orders', updated);
  await recordAuditLog(db, {
    actor: user,
    action: 'update_payment_status',
    entityType: 'order',
    entityId: id,
    summary: `Order ${id} paymentStatus -> ${paymentStatus}`,
    before: { paymentStatus: order.paymentStatus },
    after: { paymentStatus },
  });
  if (paymentStatus === 'paid' && order.paymentStatus !== 'paid') {
    await emitOrderOutboxAndNotification(db, updated, 'payment_received');
  } else if (paymentStatus === 'refunded' && order.paymentStatus !== 'refunded') {
    await emitOrderOutboxAndNotification(db, updated, 'payment_refunded');
  }
  return updated;
}

// ---------------- BACK IN STOCK, CALLBACKS, NEWSLETTER ----------------

export async function subscribeBackInStock(payload: {
  productId: string;
  email: string;
  phone?: string;
}): Promise<BackInStockSubscription> {
  await simulateNetwork(false);
  const db = await getDb();
  const product = await db.get('products', payload.productId);
  if (!product) {
    throw new ApiError(404, 'NOT_FOUND', 'Product not found');
  }
  const activeUser = useAuthStore.getState().user;
  const currentLocale = useUiStore.getState().lang;
  const entry: BackInStockSubscription = {
    id: `bis-${Date.now()}-${generateSalt().slice(0, 6)}`,
    productId: product.id,
    sku: product.sku,
    productName: product.name,
    email: payload.email.trim().toLowerCase(),
    phone: payload.phone?.trim() || undefined,
    ...(activeUser ? { userId: activeUser.id } : {}),
    locale: currentLocale,
    visitorId: getOrCreateVisitorId(),
    notified: false,
    createdAt: new Date().toISOString(),
  };
  await db.put('backInStock', entry);
  return entry;
}

export async function adminGetBackInStock(): Promise<BackInStockSubscription[]> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  const rows = await db.getAll('backInStock');
  return rows.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

export async function adminMarkBackInStockNotified(
  id: string,
): Promise<BackInStockSubscription> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const existing = await db.get('backInStock', id);
  if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Not found');
  const updated: BackInStockSubscription = { ...existing, notified: true };
  await db.put('backInStock', updated);
  await recordAuditLog(db, {
    actor: user,
    action: 'notify_back_in_stock',
    entityType: 'backInStock',
    entityId: id,
    summary: `Marked back-in-stock notified for ${existing.email}`,
  });
  return updated;
}

export async function createCallbackRequest(payload: {
  name: string;
  phone: string;
  topic?: string;
  message?: string;
}): Promise<CallbackRequest> {
  await simulateNetwork(false);
  const db = await getDb();
  const activeUser = useAuthStore.getState().user;
  const entry: CallbackRequest = {
    id: `cb-${Date.now()}-${generateSalt().slice(0, 6)}`,
    name: sanitizePlainText(payload.name, 120),
    phone: sanitizePlainText(payload.phone, 40),
    topic: payload.topic ? sanitizePlainText(payload.topic, 150) || undefined : undefined,
    message: payload.message ? sanitizePlainText(payload.message, 1000) || undefined : undefined,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  await db.put('callbacks', entry);
  await enqueueOutboxNotifications(db, {
    templateKey: 'callback_received',
    userId: activeUser?.id,
    email: activeUser?.email,
    phone: entry.phone,
    relatedEntityType: 'callback',
    relatedEntityId: entry.id,
    vars: { customerName: entry.name },
  });
  return entry;
}

export async function adminGetCallbacks(): Promise<CallbackRequest[]> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  const rows = await db.getAll('callbacks');
  return rows.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

export async function adminHandleCallback(id: string): Promise<CallbackRequest> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const existing = await db.get('callbacks', id);
  if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Callback not found');
  const updated: CallbackRequest = {
    ...existing,
    status: 'handled',
    handledBy: user.name,
    handledAt: new Date().toISOString(),
  };
  await db.put('callbacks', updated);
  await recordAuditLog(db, {
    actor: user,
    action: 'handle_callback',
    entityType: 'callback',
    entityId: id,
    summary: `Callback request ${id} handled by ${user.name}`,
  });
  return updated;
}

export async function subscribeNewsletter(
  email: string,
  locale: Locale,
): Promise<NewsletterSubscription> {
  await simulateNetwork(false);
  const db = await getDb();
  const entry: NewsletterSubscription = {
    email: email.trim().toLowerCase(),
    locale,
    subscribedAt: new Date().toISOString(),
  };
  await db.put('newsletter', entry);
  return entry;
}

export async function adminGetNewsletterSubscribers(): Promise<
  NewsletterSubscription[]
> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  const rows = await db.getAll('newsletter');
  return rows.sort(
    (a, b) =>
      new Date(b.subscribedAt).getTime() - new Date(a.subscribedAt).getTime(),
  );
}

// ---------------- INVENTORY & STOCK MOVEMENTS ----------------

export async function adminAdjustStock(params: {
  productId: string;
  delta: number;
  reason: Extract<StockMovementReason, 'restock' | 'deduction' | 'damage' | 'correction'>;
  note?: string;
  variantId?: string;
  operationId?: string;
  expectedVersion?: number;
}): Promise<AdminProduct> {
  return (await adminCommitInventory({ productId: params.productId,
    operationId: params.operationId ?? '', expectedVersion: params.expectedVersion,
    change: { kind: 'adjust', delta: params.delta, reason: params.reason, note: params.note ?? '', variantId: params.variantId },
  })).value;
}

export async function adminGetStockMovements(
  productId?: string,
): Promise<StockMovement[]> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  const rows = productId
    ? await db.getAllFromIndex('stockMovements', 'by-product', productId)
    : await db.getAll('stockMovements');
  return rows.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

export async function adminUpdateLowStockThreshold(
  productId: string,
  threshold: number,
  operation?: OperationInput,
): Promise<AdminProduct> {
  return (await adminCommitInventory({ productId, operationId: operation?.operationId ?? '',
    expectedVersion: operation?.expectedVersion, change: { kind: 'threshold', threshold },
  })).value;
}

// ---------------- PROMO RULES (CATEGORY & BRAND DISCOUNTS) ----------------

export async function getPromoRules(): Promise<PromoRule[]> {
  await simulateNetwork(false);
  const db = await getDb();
  return db.getAll('promoRules');
}

function validateRuleDiscount(discount: ProductDiscount): void {
  if (discount.type !== 'percent' && discount.type !== 'fixed') {
    throw new ApiError(400, 'INVALID_DISCOUNT', 'Invalid discount type');
  }
  if (
    typeof discount.value !== 'number' ||
    !Number.isFinite(discount.value) ||
    discount.value <= 0
  ) {
    throw new ApiError(400, 'INVALID_DISCOUNT', 'Discount value must be positive');
  }
  if (
    discount.type === 'percent' &&
    (!Number.isInteger(discount.value) || discount.value > 100)
  ) {
    throw new ApiError(
      400,
      'INVALID_DISCOUNT',
      'Percent discount must be a whole number between 1 and 100',
    );
  }
  const startMs = discount.startsAt ? Date.parse(discount.startsAt) : NaN;
  const endMs = discount.endsAt ? Date.parse(discount.endsAt) : NaN;
  if (discount.startsAt && !Number.isFinite(startMs)) {
    throw new ApiError(400, 'INVALID_DISCOUNT_DATES', 'Invalid start date');
  }
  if (discount.endsAt && !Number.isFinite(endMs)) {
    throw new ApiError(400, 'INVALID_DISCOUNT_DATES', 'Invalid end date');
  }
  if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs <= startMs) {
    throw new ApiError(
      400,
      'INVALID_DISCOUNT_DATES',
      'End date must be after start date',
    );
  }
}

export async function adminCreatePromoRule(
  payload: PromoRulePayload,
): Promise<PromoRule> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  if (!payload.targetId?.trim()) {
    throw new ApiError(400, 'INVALID_TARGET', 'Select a category or brand');
  }
  validateRuleDiscount(payload.discount);
  const nowIso = new Date().toISOString();
  const { expectedVersion: _ev, ...cleanPayload } = payload;
  const rule: PromoRule = {
    id: `promo-${Date.now()}-${generateSalt().slice(0, 5)}`,
    ...cleanPayload,
    version: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await db.put('promoRules', rule);
  await recordAuditLog(db, {
    actor: user,
    action: 'create_promo_rule',
    entityType: 'promoRule',
    entityId: rule.id,
    summary: `Promo rule on ${rule.targetType}:${rule.targetId} (${rule.discount.value}${rule.discount.type === 'percent' ? '%' : ' AMD'})`,
  });
  return rule;
}

export async function adminUpdatePromoRule(
  id: string,
  payload: Partial<PromoRulePayload>,
): Promise<PromoRule> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const existing = await db.get('promoRules', id);
  if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Promo rule not found');
  assertExpectedVersion(existing, payload.expectedVersion);
  const { expectedVersion: _ev, ...cleanPayload } = payload;
  validateRuleDiscount(cleanPayload.discount ?? existing.discount);
  const updated: PromoRule = {
    ...existing,
    ...cleanPayload,
    discount: cleanPayload.discount ?? existing.discount,
    version: nextVersion(existing.version),
    updatedAt: new Date().toISOString(),
  };
  await db.put('promoRules', updated);
  await recordAuditLog(db, {
    actor: user,
    action: 'update_promo_rule',
    entityType: 'promoRule',
    entityId: id,
    summary: `Updated promo rule ${id}`,
    before: { discount: existing.discount },
    after: { discount: updated.discount },
  });
  return updated;
}

export async function adminDeletePromoRule(id: string): Promise<void> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  await db.delete('promoRules', id);
  await recordAuditLog(db, {
    actor: user,
    action: 'delete_promo_rule',
    entityType: 'promoRule',
    entityId: id,
    summary: `Deleted promo rule ${id}`,
  });
}

// ---------------- ADMIN PRODUCTS EXTRAS (BULK, DUPLICATE, CSV IMPORT) ----------------

export async function adminDuplicateProduct(id: string): Promise<AdminProduct> {
  const request = { operationId: generateSalt(), ids: [id], operation: { kind: 'duplicate' as const } };
  const [preview] = await adminRunProductOperation(request);
  if (!preview.before || preview.errorCode) throw new ApiError(409, preview.errorCode ?? 'NOT_FOUND', 'Cannot duplicate product');
  const [result] = await adminRunProductOperation({ ...request, expectedVersions: { [id]: preview.before.version ?? 1 } }, false);
  if (!result.after || result.errorCode) throw new ApiError(409, result.errorCode ?? 'NOT_FOUND', 'Cannot duplicate product');
  return result.after;
}

export async function adminBulkUpdateProducts(
  ids: string[],
  patch: {
    categoryId?: string;
    brandId?: string;
    active?: boolean;
    discount?: ProductDiscount | null;
    stock?: number;
    price?: number;
    availabilityType?: ProductAvailabilityType;
    leadTimeDays?: DayRange | null;
    handlingDays?: number | null;
    pickupReady?: boolean;
  },
): Promise<AdminProduct[]> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const promoRules = await db.getAll('promoRules');
  const canSeeCost = canViewCostPrice(user.role);
  const tx = db.transaction(['products', 'stockMovements'], 'readwrite');
  const prodStore = tx.objectStore('products');
  const movStore = tx.objectStore('stockMovements');
  const updated: AdminProduct[] = [];
  const restockTransitions: { prev: Product; next: Product }[] = [];
  const nowMs = Date.now();

  try {
    for (const id of ids) {
      const prod = await prodStore.get(id);
      if (!prod) continue;
      const next = applyProductBulkPatch(prod, patch, nowMs);
      await prodStore.put(next);
      if (next.stock !== prod.stock) {
        await movStore.put(
          buildStockMovementEntry({
            product: next,
            delta: next.stock - prod.stock,
            previousStock: prod.stock,
            nextStock: next.stock,
            reason: 'correction',
            actorId: user.id,
            actorName: user.name,
            note: 'Bulk stock update',
          }),
        );
      }
      restockTransitions.push({ prev: prod, next });
      updated.push(toAdminProduct(next, nowMs, promoRules, canSeeCost));
    }
    await tx.done;
  } catch (error) {
    try { tx.abort(); } catch { /* The transaction may already be aborted. */ }
    await tx.done.catch(() => undefined);
    throw error;
  }

  await recordAuditLog(db, {
    actor: user,
    action: 'bulk_update_products',
    entityType: 'product',
    entityId: ids.join(','),
    summary: `Bulk updated ${updated.length} products`,
    after: patch,
  });

  for (const { prev, next } of restockTransitions) {
    await processBackInStockRestock(db, next, prev.stock, next.stock, user);
  }

  return updated;
}

export async function adminImportProductsCsv(
  rows: ProductPayload[],
): Promise<AdminProduct[]> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const canSeeCost = canViewCostPrice(user.role);
  const [allProducts, metaNext, settings, promoRules] = await Promise.all([
    db.getAll('products'),
    db.get('meta', 'nextInternalCode'),
    db.get('settings', 'default'),
    db.getAll('promoRules'),
  ]);
  const defaultMarkup = settings?.defaultMarkupPercent ?? 50;
  let nextCode = Math.max(
    typeof metaNext?.value === 'number' ? metaNext.value : 1000,
    allProducts.reduce((m, p) => (p.internalCode > m ? p.internalCode : m), 999) +
      1,
  );

  const tx = db.transaction(['products', 'meta'], 'readwrite');
  const created: AdminProduct[] = [];
  const createdRaw: Product[] = [];
  const usedSlugs = new Set(allProducts.map((p) => p.slug));
  const nowMs = Date.now();

  for (const row of rows) {
    const baseSlug = row.slug.trim().toLowerCase();
    const slug = usedSlugs.has(baseSlug)
      ? `${baseSlug}-${generateSalt().slice(0, 4)}`
      : baseSlug;
    usedSlugs.add(slug);

    const markupPercent =
      canSeeCost && row.markupPercent !== undefined
        ? row.markupPercent
        : defaultMarkup;
    const cost = Math.max(
      10,
      canSeeCost && row.cost !== undefined
        ? row.cost
        : roundTo10((row.price ?? 10000) / (1 + markupPercent / 100)),
    );
    const price =
      row.price && row.price > 0
        ? roundTo10(row.price)
        : computeSellingPrice(cost, markupPercent);

    const product: Product = {
      id: `prod-${Date.now()}-${generateSalt().slice(0, 6)}`,
      slug,
      name: {
        hy: sanitizePlainText(row.name.hy, 200),
        ru: sanitizePlainText(row.name.ru, 200),
      },
      description: {
        hy: sanitizePlainText(row.description.hy, 4000),
        ru: sanitizePlainText(row.description.ru, 4000),
      },
      cost,
      price,
      markupPercent,
      categoryId: row.categoryId,
      brandId: row.brandId,
      images:
        row.images && row.images.length > 0
          ? row.images
          : [getCategoryStudioImage(slug)],
      specs: row.specs ?? [],
      stock: Math.max(0, Math.floor(row.stock ?? 0)),
      sku: sanitizePlainText(row.sku, 64),
      internalCode: nextCode++,
      active: Boolean(row.active),
      // Imported supplier rows default to on order until an admin edits them.
      availabilityType:
        row.availabilityType ?? ((row.stock ?? 0) > 0 ? 'in_stock' : 'on_order'),
      ...(row.leadTimeDays
        ? { leadTimeDays: row.leadTimeDays }
        : (row.stock ?? 0) > 0
          ? {}
          : { leadTimeDays: { min: 5, max: 7 } }),
      ...(typeof row.handlingDays === 'number' ? { handlingDays: row.handlingDays } : {}),
      pickupReady: row.pickupReady ?? true,
      version: 1,
      createdAt: new Date().toISOString(),
    };
    await tx.objectStore('products').put(product);
    createdRaw.push(product);
    created.push(toAdminProduct(product, nowMs, promoRules, canSeeCost));
  }

  await tx.objectStore('meta').put({ key: 'nextInternalCode', value: nextCode });
  await tx.done;

  await recordAuditLog(db, {
    actor: user,
    action: 'import_products_csv',
    entityType: 'product',
    entityId: 'bulk',
    summary: `Imported ${created.length} products from CSV`,
  });

  for (const prod of createdRaw) {
    if (prod.stock > 0) {
      await processBackInStockRestock(db, prod, 0, prod.stock, user);
    }
  }

  return created;
}

export async function adminValidateProductsCsv(
  rawRows: Record<string, string>[],
): Promise<CsvImportValidationResult> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  const [products, categories, brands] = await Promise.all([
    db.getAll('products'),
    db.getAll('categories'),
    db.getAll('brands'),
  ]);
  const existingSkus = new Set(products.map((p) => p.sku.trim().toLowerCase()));
  const existingSlugs = new Set(products.map((p) => p.slug.trim().toLowerCase()));
  const batchSkus = new Set<string>();
  const validCategoryIds = new Set(categories.map((c) => c.id));
  const categoryBySlug = new Map(categories.map((c) => [c.slug.toLowerCase(), c.id]));
  const validBrandIds = new Set(brands.map((b) => b.id));
  const brandBySlug = new Map(brands.map((b) => [b.slug.toLowerCase(), b.id]));

  const validRows: ProductPayload[] = [];
  const errors: CsvImportRowError[] = [];

  rawRows.forEach((raw, idx) => {
    const rowNumber = idx + 2; // 1-based + CSV header
    const sku = (raw.sku ?? '').trim();
    const nameHy = (raw.name_hy ?? raw.nameHy ?? '').trim();
    const nameRu = (raw.name_ru ?? raw.nameRu ?? nameHy).trim();
    const slugRaw = (
      raw.slug ||
      nameHy
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-|-$/g, '') ||
      `prod-${Date.now()}-${idx}`
    )
      .trim()
      .toLowerCase();

    if (!sku) {
      errors.push({ rowNumber, messageKey: 'admin.csv.errMissingSku', field: 'sku' });
      return;
    }
    if (!nameHy) {
      errors.push({ rowNumber, sku, messageKey: 'admin.csv.errMissingName', field: 'name_hy' });
      return;
    }
    const skuLower = sku.toLowerCase();
    if (existingSkus.has(skuLower) || batchSkus.has(skuLower)) {
      errors.push({
        rowNumber,
        sku,
        messageKey: 'admin.csv.errDuplicateSku',
        field: 'sku',
      });
      return;
    }

    const catRaw = (raw.categoryId ?? raw.category ?? '').trim();
    const resolvedCategoryId =
      (validCategoryIds.has(catRaw) ? catRaw : categoryBySlug.get(catRaw.toLowerCase())) ??
      categories[0]?.id;
    if (catRaw && !validCategoryIds.has(catRaw) && !categoryBySlug.has(catRaw.toLowerCase())) {
      errors.push({
        rowNumber,
        sku,
        messageKey: 'admin.csv.errInvalidCategory',
        field: 'categoryId',
        detail: catRaw,
      });
      return;
    }

    const brandRaw = (raw.brandId ?? raw.brand ?? '').trim();
    const resolvedBrandId =
      (validBrandIds.has(brandRaw) ? brandRaw : brandBySlug.get(brandRaw.toLowerCase())) ??
      brands[0]?.id;
    if (brandRaw && !validBrandIds.has(brandRaw) && !brandBySlug.has(brandRaw.toLowerCase())) {
      errors.push({
        rowNumber,
        sku,
        messageKey: 'admin.csv.errInvalidBrand',
        field: 'brandId',
        detail: brandRaw,
      });
      return;
    }

    const costRaw = raw.cost !== undefined && raw.cost !== '' ? Number(raw.cost) : undefined;
    const priceRaw = raw.price !== undefined && raw.price !== '' ? Number(raw.price) : undefined;
    const markupRaw =
      raw.markupPercent !== undefined && raw.markupPercent !== ''
        ? Number(raw.markupPercent)
        : 50;
    const stockRaw = raw.stock !== undefined && raw.stock !== '' ? Number(raw.stock) : 0;

    if (costRaw !== undefined && (!Number.isFinite(costRaw) || costRaw <= 0)) {
      errors.push({ rowNumber, sku, messageKey: 'admin.csv.errInvalidCost', field: 'cost' });
      return;
    }
    if (priceRaw !== undefined && (!Number.isFinite(priceRaw) || priceRaw <= 0)) {
      errors.push({ rowNumber, sku, messageKey: 'admin.csv.errInvalidPrice', field: 'price' });
      return;
    }
    if (!Number.isFinite(stockRaw) || stockRaw < 0) {
      errors.push({ rowNumber, sku, messageKey: 'admin.csv.errInvalidStock', field: 'stock' });
      return;
    }
    if (!Number.isFinite(markupRaw) || markupRaw < 0 || markupRaw > 500) {
      errors.push({
        rowNumber,
        sku,
        messageKey: 'admin.csv.errInvalidMarkup',
        field: 'markupPercent',
      });
      return;
    }

    if (costRaw === undefined && priceRaw === undefined) {
      errors.push({ rowNumber, sku, messageKey: 'admin.csv.errMissingPrice', field: 'price' });
      return;
    }

    batchSkus.add(skuLower);
    const uniqueSlug = existingSlugs.has(slugRaw)
      ? `${slugRaw}-${idx + 1}`
      : slugRaw;
    existingSlugs.add(uniqueSlug);

    // Delivery columns (all optional — defaults keep the current behaviour).
    const availabilityRaw = (
      raw.availabilitytype ??
      raw.availability ??
      ''
    )
      .trim()
      .toLowerCase();
    const AVAILABILITY_VALUES = [
      'in_stock',
      'on_order',
      'out_of_stock',
      'discontinued',
    ] as const;
    if (availabilityRaw && !AVAILABILITY_VALUES.includes(
      availabilityRaw as (typeof AVAILABILITY_VALUES)[number],
    )) {
      errors.push({
        rowNumber,
        sku,
        messageKey: 'admin.csv.errInvalidAvailability',
        field: 'availabilityType',
        detail: availabilityRaw,
      });
      return;
    }

    const leadMinRaw = raw.leadmin ?? raw.lead_min ?? '';
    const leadMaxRaw = raw.leadmax ?? raw.lead_max ?? '';
    let leadRange: { min: number; max: number } | undefined;
    if (leadMinRaw !== '' || leadMaxRaw !== '') {
      const parsedMin = Number(leadMinRaw);
      const parsedMax = Number(leadMaxRaw === '' ? leadMinRaw : leadMaxRaw);
      if (
        !Number.isFinite(parsedMin) ||
        !Number.isFinite(parsedMax) ||
        parsedMin < 0 ||
        parsedMax < 0 ||
        parsedMin > parsedMax ||
        parsedMax > 365
      ) {
        errors.push({
          rowNumber,
          sku,
          messageKey: 'admin.csv.errInvalidLead',
          field: 'leadTimeDays',
          detail: `${leadMinRaw}-${leadMaxRaw}`,
        });
        return;
      }
      leadRange = {
        min: Math.floor(parsedMin),
        max: Math.floor(parsedMax),
      };
    }

    const handlingRaw = (raw.handlingdays ?? raw.handling_days ?? '').trim();
    let handlingDays: number | undefined;
    if (handlingRaw !== '') {
      const parsedHandling = Number(handlingRaw);
      if (
        !Number.isFinite(parsedHandling) ||
        parsedHandling < 0 ||
        parsedHandling > 60
      ) {
        errors.push({
          rowNumber,
          sku,
          messageKey: 'admin.csv.errInvalidHandling',
          field: 'handlingDays',
          detail: handlingRaw,
        });
        return;
      }
      handlingDays = Math.floor(parsedHandling);
    }

    const pickupRaw = (raw.pickupready ?? raw.pickup_ready ?? '').trim().toLowerCase();

    validRows.push({
      sku,
      slug: uniqueSlug,
      name: { hy: nameHy, ru: nameRu || nameHy },
      description: {
        hy: (raw.description_hy ?? '').trim(),
        ru: (raw.description_ru ?? '').trim(),
      },
      cost: costRaw,
      price: priceRaw,
      markupPercent: markupRaw,
      stock: Math.floor(stockRaw),
      categoryId: resolvedCategoryId ?? 'cat-tools',
      brandId: resolvedBrandId ?? 'brand-bosch',
      images: [],
      specs: [],
      active: raw.active !== 'false' && raw.active !== '0',
      ...(availabilityRaw
        ? {
            availabilityType:
              availabilityRaw as (typeof AVAILABILITY_VALUES)[number],
          }
        : {}),
      ...(leadRange ? { leadTimeDays: leadRange } : {}),
      ...(handlingDays !== undefined ? { handlingDays } : {}),
      ...(pickupRaw !== ''
        ? { pickupReady: pickupRaw !== 'false' && pickupRaw !== '0' }
        : {}),
    });
  });

  return {
    validRows,
    errors,
    totalRows: rawRows.length,
  };
}

export async function adminRestoreProducts(
  products: Product[],
): Promise<AdminProduct[]> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const promoRules = await db.getAll('promoRules');
  const canSeeCost = canViewCostPrice(user.role);
  const tx = db.transaction(['products', 'meta', 'auditLogs'], 'readwrite');
  const restored: AdminProduct[] = [];
  const nowMs = Date.now();
  try {
    const store = tx.objectStore('products');
    for (const snapshot of new Map(products.filter((p) => p?.id).map((p) => [p.id, p])).values()) {
      const key = `deleted-product:${snapshot.id}`;
      const receipt = await tx.objectStore('meta').get(key);
      if (typeof receipt?.value !== 'string') throw new ApiError(404, 'NOT_FOUND', 'No stored deletion to undo');
      const saved = JSON.parse(receipt.value) as { product: Product; actorId: string; restored?: boolean };
      if (saved.actorId !== user.id && user.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'Only the deleting staff member or an administrator can undo');
      if ((snapshot.version ?? 1) !== (saved.product.version ?? 1)) throw new ApiError(409, 'VERSION_CONFLICT', 'The deletion has changed');
      const current = await store.get(snapshot.id);
      if (saved.restored) {
        if (current) continue;
        throw new ApiError(409, 'VERSION_CONFLICT', 'The product changed after restoration');
      }
      if (current) throw new ApiError(409, 'VERSION_CONFLICT', 'An existing product cannot be overwritten by undo');
      const all = await store.getAll();
      if (all.some((p) => p.sku.trim().toLowerCase() === saved.product.sku.trim().toLowerCase())) throw new ApiError(409, 'SKU_TAKEN', 'Product SKU already exists');
      if (all.some((p) => p.slug === saved.product.slug)) throw new ApiError(409, 'SLUG_TAKEN', 'Product slug already exists');
      if (all.some((p) => p.internalCode === saved.product.internalCode)) throw new ApiError(409, 'VERSION_CONFLICT', 'Product internal code already exists');
      // Restore authoritative private/pricing fields, never the role-projected UI snapshot.
      const product: Product = { ...saved.product, version: nextVersion(saved.product.version) };
      await store.put(product);
      await tx.objectStore('meta').put({ key, value: JSON.stringify({ ...saved, restored: true }) });
      restored.push(toAdminProduct(product, nowMs, promoRules, canSeeCost));
    }
    if (restored.length) {
      await tx.objectStore('auditLogs').put({
        id: `audit-${crypto.randomUUID()}`, actorId: user.id, actorName: user.name, actorRole: user.role,
        action: 'restore_products', entityType: 'product', entityId: restored.map((p) => p.id).join(','),
        summary: `Undo delete restored ${restored.length} product(s)`, createdAt: new Date(nowMs).toISOString(),
      });
    }
    await tx.done;
  } catch (error) {
    try { tx.abort(); } catch { /* The transaction may already be aborted. */ }
    await tx.done.catch(() => undefined);
    throw error;
  }
  return restored;
}

export async function adminGlobalSearch(
  query: string,
): Promise<AdminGlobalSearchResult> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const q = query.trim().toLowerCase();
  if (!q) {
    return { products: [], orders: [], users: [] };
  }
  const codeDigits = q.startsWith('#') ? q.slice(1).trim() : q;
  const isCodeDigits = codeDigits.length > 0 && /^\d+$/.test(codeDigits);
  const nowMs = Date.now();
  const canSeeCost = canViewCostPrice(user.role);

  const [allProducts, allOrders, allUsers, promoRules] = await Promise.all([
    db.getAll('products'),
    db.getAll('orders'),
    user.role === 'admin' ? db.getAll('users') : Promise.resolve([]),
    db.getAll('promoRules'),
  ]);

  const products = allProducts
    .filter((p) => {
      if (isCodeDigits && String(p.internalCode ?? '').startsWith(codeDigits)) {
        return true;
      }
      const hay = [p.name.hy, p.name.ru, p.sku, p.slug].join(' ').toLowerCase();
      return hay.includes(q);
    })
    .slice(0, 6)
    .map((p) => toAdminProduct(p, nowMs, promoRules, canSeeCost));

  const orders = allOrders
    .filter((o) => {
      const hay = [
        o.id,
        o.customer.name,
        o.customer.phone,
        o.customer.email ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    })
    .sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    )
    .slice(0, 6);

  const users =
    user.role === 'admin'
      ? allUsers
          .filter((u) => {
            const hay = `${u.name} ${u.email} ${u.phone}`.toLowerCase();
            return hay.includes(q);
          })
          .slice(0, 6)
          .map(stripPassword)
      : [];

  return { products, orders, users };
}

// ---------------- CUSTOMER LTV ----------------

export async function adminGetUserOrderStats(): Promise<
  Record<string, { count: number; ltv: number }>
> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin']);
  const db = await getDb();
  const [users, orders] = await Promise.all([
    db.getAll('users'),
    db.getAll('orders'),
  ]);
  const map: Record<string, { count: number; ltv: number }> = {};
  for (const user of users) {
    const owned = orders.filter((o) => isOrderOwnedByUser(o, user));
    const ltv = owned
      .filter((o) => o.status !== 'cancelled' && o.status !== 'returned')
      .reduce((sum, o) => sum + o.total, 0);
    map[user.id] = { count: owned.length, ltv };
  }
  return map;
}

// ---------------- AUDIT LOG & DATABASE BACKUP (ADMIN ONLY) ----------------

export async function adminGetAuditLogs(params?: {
  entityType?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}): Promise<Paginated<AuditLogEntry>> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin']);
  const db = await getDb();
  const all = await db.getAll('auditLogs');
  const needle = params?.search?.trim().toLowerCase() ?? '';
  const filtered = all
    .filter(
      (entry) => !params?.entityType || entry.entityType === params.entityType,
    )
    .filter(
      (entry) =>
        !needle ||
        entry.actorName.toLowerCase().includes(needle) ||
        entry.action.toLowerCase().includes(needle) ||
        entry.entityId.toLowerCase().includes(needle) ||
        entry.summary.toLowerCase().includes(needle),
    )
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  return paginate(filtered, params?.page ?? 1, params?.pageSize ?? 50);
}

const BACKUP_STORE_NAMES = [
  ...RETAIL_STORES,
  'products',
  'categories',
  'brands',
  'orders',
  'users',
  'addresses',
  'coupons',
  'settings',
  'meta',
  'wishlist',
  'reviews',
  'stockMovements',
  'backInStock',
  'callbacks',
  'newsletter',
  'auditLogs',
  'promoRules',
  'outbox',
  'notificationTemplates',
  'notificationPreferences',
  'inAppNotifications',
  'chatConversations',
  'chatMessages',
  // CMS layer (DB v8): content records carry their own 20-deep version history.
  'content',
  'media',
] as const;

export async function adminExportDatabase(): Promise<DatabaseBackupPayload> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin']);
  const stores: Record<string, unknown[]> = {};
  const snapshot = db.transaction([...BACKUP_STORE_NAMES], 'readonly');
  for (const storeName of BACKUP_STORE_NAMES) {
    stores[storeName] = await snapshot.objectStore(storeName).getAll();
  }
  await snapshot.done;
  await recordAuditLog(db, {
    actor: user,
    action: 'export_database',
    entityType: 'system',
    entityId: 'backup',
    summary: `Exported JSON database backup (${BACKUP_STORE_NAMES.length} stores)`,
  });
  return {
    version: DB_VERSION,
    exportedAt: new Date().toISOString(),
    stores,
  };
}

export async function adminImportDatabase(
  payload: DatabaseBackupPayload,
): Promise<{ ok: true; restoredCounts: Record<string, number> }> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin']);

  if (
    !payload ||
    typeof payload !== 'object' ||
    typeof payload.version !== 'number' ||
    payload.version < 4 || payload.version > DB_VERSION ||
    !payload.stores ||
    typeof payload.stores !== 'object' ||
    !Array.isArray(payload.stores.products) ||
    !Array.isArray(payload.stores.users) ||
    !Array.isArray(payload.stores.categories) ||
    !Array.isArray(payload.stores.brands) ||
    !Array.isArray(payload.stores.orders)
  ) {
    throw new ApiError(
      400,
      'INVALID_BACKUP',
      'Invalid backup format or unsupported schema version',
    );
  }

  for (const [storeName, rows] of Object.entries(payload.stores)) {
    if (
      (BACKUP_STORE_NAMES as readonly string[]).includes(storeName) &&
      rows !== undefined &&
      !Array.isArray(rows)
    ) {
      throw new ApiError(
        400,
        'INVALID_BACKUP',
        `Store "${storeName}" must be an array`,
      );
    }
  }

  const tx = db.transaction([...BACKUP_STORE_NAMES], 'readwrite');
  const restoredCounts: Record<string, number> = {};

  try {
  const current: Record<string, unknown[]> = {};
  for (const storeName of BACKUP_STORE_NAMES) current[storeName] = await tx.objectStore(storeName).getAll();
  validateRetailBackup(payload.stores, current);

  for (const storeName of BACKUP_STORE_NAMES) {
    const store = tx.objectStore(storeName);
    const rows = payload.stores[storeName];
    if (!Array.isArray(rows)) {
      // The file predates this store (e.g. a pre-v8 backup without `content`).
      // Leave the live rows intact instead of wiping them.
      restoredCounts[storeName] = await store.count();
      continue;
    }
    await store.clear();
    let count = 0;
    for (const row of rows) {
      if (row && typeof row === 'object') {
        await store.put(row as never);
        count += 1;
      }
    }
    restoredCounts[storeName] = count;
  }
  await tx.objectStore('auditLogs').put({
    id: `audit-${crypto.randomUUID()}`, actorId: user.id, actorName: user.name, actorRole: user.role,
    action: 'import_database', entityType: 'system', entityId: 'restore',
    summary: `Restored JSON backup from ${payload.exportedAt}`, after: restoredCounts,
    createdAt: new Date().toISOString(),
  });
  await tx.done;
  } catch (error) {
    try { tx.abort(); } catch { /* The transaction may already be complete. */ }
    await tx.done.catch(() => undefined);
    throw error;
  }

  return { ok: true, restoredCounts };
}
