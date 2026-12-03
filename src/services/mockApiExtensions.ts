import {
  computeDiscountedPrice,
  computeMargin,
  computeSellingPrice,
  resolveProductPricing,
  roundTo10,
} from '../lib/pricing';
import { getOrCreateVisitorId } from '../lib/notifications';
import { buildSearchSuggestions } from '../lib/search';
import { useAuthStore } from '../store/authStore';
import { useUiStore } from '../store/uiStore';
import { generateSalt, hashPassword, timingSafeEqual } from './crypto';
import { getDb } from './db';
import {
  emitOrderOutboxAndNotification,
  enqueueOutboxNotifications,
  processBackInStockRestock,
} from './mockApiCommunication';
import {
  buildStockMovementEntry,
  isOrderOwnedByUser,
  normalizePhoneDigits,
  paginate,
  recordAuditLog,
  requireAuthorizedSession,
  requireSession,
  simulateNetwork,
  toAdminProduct,
} from './mockApiCore';
import {
  ApiError,
  type AdminProduct,
  type AuditLogEntry,
  type BackInStockSubscription,
  type CallbackRequest,
  type CartValidationLineIssue,
  type CreateReviewPayload,
  type DatabaseBackupPayload,
  type Locale,
  type NewsletterSubscription,
  type Order,
  type Paginated,
  type PaymentStatus,
  type Product,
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
  const [promoRules, allCategories, allBrands] = await Promise.all([
    db.getAll('promoRules'),
    db.getAll('categories'),
    db.getAll('brands'),
  ]);
  void allCategories;
  void allBrands;
  const nowMs = Date.now();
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
    const currentPrice = Math.max(
      10,
      resolved.price + (variant?.priceDelta ?? 0),
    );
    const availableStock = variant?.stock ?? prod.stock;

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

    if (availableStock <= 0) {
      issues.push({
        productId: prod.id,
        variantId: line.variantId,
        type: 'out_of_stock',
        currentPrice,
        requestedQty: line.qty,
        availableStock: 0,
      });
    } else if (line.qty > availableStock) {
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
      availableStock > 0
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

export async function getWishlist(ownerKey: string): Promise<string[]> {
  await simulateNetwork(false);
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
  const db = await getDb();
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
    title: payload.title?.trim() || undefined,
    comment: payload.comment.trim(),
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
): Promise<Order> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const order = await db.get('orders', id);
  if (!order) {
    throw new ApiError(404, 'NOT_FOUND', 'Order not found');
  }
  const updated: Order = { ...order, paymentStatus };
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
    name: payload.name.trim(),
    phone: payload.phone.trim(),
    topic: payload.topic?.trim() || undefined,
    message: payload.message?.trim() || undefined,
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
  reason: Extract<StockMovementReason, 'restock' | 'damage' | 'correction'>;
  note?: string;
}): Promise<AdminProduct> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const product = await db.get('products', params.productId);
  if (!product) {
    throw new ApiError(404, 'NOT_FOUND', 'Product not found');
  }
  const nextStock = product.stock + params.delta;
  if (nextStock < 0) {
    throw new ApiError(
      400,
      'INVALID_STOCK',
      'Resulting stock cannot be negative',
    );
  }
  const updated: Product = { ...product, stock: nextStock };
  const movement = buildStockMovementEntry({
    product,
    delta: params.delta,
    previousStock: product.stock,
    nextStock,
    reason: params.reason,
    actorId: user.id,
    actorName: user.name,
    note: params.note,
  });

  const tx = db.transaction(['products', 'stockMovements'], 'readwrite');
  await tx.objectStore('products').put(updated);
  await tx.objectStore('stockMovements').put(movement);
  await tx.done;

  await recordAuditLog(db, {
    actor: user,
    action: 'adjust_stock',
    entityType: 'product',
    entityId: product.id,
    summary: `${product.sku}: stock ${product.stock} -> ${nextStock} (${params.reason})`,
    before: { stock: product.stock },
    after: { stock: nextStock, reason: params.reason },
  });

  await processBackInStockRestock(db, updated, product.stock, nextStock, user);

  return toAdminProduct(updated);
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
): Promise<AdminProduct> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const product = await db.get('products', productId);
  if (!product) {
    throw new ApiError(404, 'NOT_FOUND', 'Product not found');
  }
  const updated: Product = {
    ...product,
    lowStockThreshold: Math.max(0, Math.floor(threshold)),
  };
  await db.put('products', updated);
  await recordAuditLog(db, {
    actor: user,
    action: 'update_low_stock_threshold',
    entityType: 'product',
    entityId: productId,
    summary: `${product.sku} lowStockThreshold -> ${updated.lowStockThreshold}`,
  });
  return toAdminProduct(updated);
}

// ---------------- PROMO RULES (CATEGORY & BRAND DISCOUNTS) ----------------

export async function getPromoRules(): Promise<PromoRule[]> {
  await simulateNetwork(false);
  const db = await getDb();
  return db.getAll('promoRules');
}

export async function adminCreatePromoRule(
  payload: PromoRulePayload,
): Promise<PromoRule> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const nowIso = new Date().toISOString();
  const rule: PromoRule = {
    id: `promo-${Date.now()}-${generateSalt().slice(0, 5)}`,
    ...payload,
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
  const updated: PromoRule = {
    ...existing,
    ...payload,
    discount: payload.discount ?? existing.discount,
    updatedAt: new Date().toISOString(),
  };
  await db.put('promoRules', updated);
  await recordAuditLog(db, {
    actor: user,
    action: 'update_promo_rule',
    entityType: 'promoRule',
    entityId: id,
    summary: `Updated promo rule ${id}`,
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
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const source = await db.get('products', id);
  if (!source) throw new ApiError(404, 'NOT_FOUND', 'Product not found');
  const suffix = generateSalt().slice(0, 4);
  const allProducts = await db.getAll('products');
  const nextMeta = await db.get('meta', 'nextInternalCode');
  const maxCode = allProducts.reduce(
    (m, p) => (p.internalCode > m ? p.internalCode : m),
    999,
  );
  const nextCode = Math.max(
    typeof nextMeta?.value === 'number' ? nextMeta.value : 1000,
    maxCode + 1,
  );
  const copy: Product = {
    ...source,
    id: `prod-${Date.now()}-${suffix}`,
    slug: `${source.slug}-copy-${suffix}`,
    sku: `${source.sku}-${suffix.toUpperCase()}`,
    internalCode: nextCode,
    active: false,
    reviewCount: 0,
    ratingAvg: 0,
    createdAt: new Date().toISOString(),
  };
  const tx = db.transaction(['products', 'meta'], 'readwrite');
  await tx.objectStore('products').put(copy);
  await tx.objectStore('meta').put({
    key: 'nextInternalCode',
    value: nextCode + 1,
  });
  await tx.done;

  await recordAuditLog(db, {
    actor: user,
    action: 'duplicate_product',
    entityType: 'product',
    entityId: copy.id,
    summary: `Duplicated ${source.sku} -> ${copy.sku}`,
  });
  return toAdminProduct(copy);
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
  },
): Promise<AdminProduct[]> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const tx = db.transaction('products', 'readwrite');
  const updated: AdminProduct[] = [];
  const restockTransitions: { prev: Product; next: Product }[] = [];
  const nowMs = Date.now();

  for (const id of ids) {
    const prod = await tx.store.get(id);
    if (!prod) continue;
    let next: Product = {
      ...prod,
      ...(patch.categoryId ? { categoryId: patch.categoryId } : {}),
      ...(patch.brandId ? { brandId: patch.brandId } : {}),
      ...(typeof patch.active === 'boolean' ? { active: patch.active } : {}),
      ...(typeof patch.stock === 'number'
        ? { stock: Math.max(0, Math.floor(patch.stock)) }
        : {}),
    };
    if (typeof patch.price === 'number' && patch.price > 0) {
      const rounded = roundTo10(patch.price);
      next.price = rounded;
      next.originalPrice = undefined;
      next.discount = undefined;
    } else if (patch.discount === null) {
      const base =
        prod.originalPrice && prod.originalPrice > 0
          ? prod.originalPrice
          : prod.price;
      next = { ...next, price: base };
      delete next.discount;
      delete next.originalPrice;
    } else if (patch.discount) {
      const baseOrig =
        prod.originalPrice && prod.originalPrice > 0
          ? prod.originalPrice
          : computeSellingPrice(prod.cost, prod.markupPercent) || prod.price;
      const calc = computeDiscountedPrice(baseOrig, patch.discount, nowMs);
      next.originalPrice = baseOrig;
      next.discount = patch.discount;
      next.price = calc.price;
    }
    await tx.store.put(next);
    restockTransitions.push({ prev: prod, next });
    updated.push(toAdminProduct(next, nowMs));
  }
  await tx.done;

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
  const allProducts = await db.getAll('products');
  const metaNext = await db.get('meta', 'nextInternalCode');
  let nextCode = Math.max(
    typeof metaNext?.value === 'number' ? metaNext.value : 1000,
    allProducts.reduce((m, p) => (p.internalCode > m ? p.internalCode : m), 999) +
      1,
  );

  const tx = db.transaction(['products', 'meta'], 'readwrite');
  const created: AdminProduct[] = [];
  const createdRaw: Product[] = [];
  const usedSlugs = new Set(allProducts.map((p) => p.slug));

  for (const row of rows) {
    const baseSlug = row.slug.trim().toLowerCase();
    const slug = usedSlugs.has(baseSlug)
      ? `${baseSlug}-${generateSalt().slice(0, 4)}`
      : baseSlug;
    usedSlugs.add(slug);

    const cost = Math.max(10, row.cost ?? roundTo10((row.price ?? 10000) / 1.5));
    const markupPercent = row.markupPercent ?? 50;
    const price =
      row.price && row.price > 0
        ? roundTo10(row.price)
        : computeSellingPrice(cost, markupPercent);

    const product: Product = {
      id: `prod-${Date.now()}-${generateSalt().slice(0, 6)}`,
      slug,
      name: row.name,
      description: row.description,
      cost,
      price,
      markupPercent,
      categoryId: row.categoryId,
      brandId: row.brandId,
      images:
        row.images && row.images.length > 0
          ? row.images
          : [`https://picsum.photos/seed/${slug}/800/800`],
      specs: row.specs ?? [],
      stock: Math.max(0, Math.floor(row.stock ?? 0)),
      sku: row.sku.trim(),
      internalCode: nextCode++,
      active: Boolean(row.active),
      createdAt: new Date().toISOString(),
    };
    await tx.objectStore('products').put(product);
    createdRaw.push(product);
    const { margin, marginPercent } = computeMargin(product.price, product.cost);
    created.push({
      ...product,
      margin,
      marginPercent,
      discountStatus: null,
      discountPercent: 0,
    });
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
  page?: number;
  pageSize?: number;
}): Promise<Paginated<AuditLogEntry>> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin']);
  const db = await getDb();
  const all = await db.getAll('auditLogs');
  const filtered = all
    .filter(
      (entry) => !params?.entityType || entry.entityType === params.entityType,
    )
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  return paginate(filtered, params?.page ?? 1, params?.pageSize ?? 50);
}

const BACKUP_STORE_NAMES = [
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
] as const;

export async function adminExportDatabase(): Promise<DatabaseBackupPayload> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin']);
  const stores: Record<string, unknown[]> = {};
  for (const storeName of BACKUP_STORE_NAMES) {
    stores[storeName] = await db.getAll(storeName);
  }
  await recordAuditLog(db, {
    actor: user,
    action: 'export_database',
    entityType: 'system',
    entityId: 'backup',
    summary: `Exported JSON database backup (${BACKUP_STORE_NAMES.length} stores)`,
  });
  return {
    version: 6,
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
    payload.version < 4 ||
    !payload.stores ||
    typeof payload.stores !== 'object' ||
    !Array.isArray(payload.stores.products) ||
    !Array.isArray(payload.stores.users)
  ) {
    throw new ApiError(
      400,
      'INVALID_BACKUP',
      'Invalid backup format or unsupported schema version',
    );
  }

  const tx = db.transaction([...BACKUP_STORE_NAMES], 'readwrite');
  const restoredCounts: Record<string, number> = {};

  for (const storeName of BACKUP_STORE_NAMES) {
    const store = tx.objectStore(storeName);
    await store.clear();
    const rows = payload.stores[storeName];
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (row && typeof row === 'object') {
          await store.put(row as never);
        }
      }
      restoredCounts[storeName] = rows.length;
    } else {
      restoredCounts[storeName] = 0;
    }
  }
  await tx.done;

  await recordAuditLog(db, {
    actor: user,
    action: 'import_database',
    entityType: 'system',
    entityId: 'restore',
    summary: `Restored JSON backup from ${payload.exportedAt}`,
    after: restoredCounts,
  });

  return { ok: true, restoredCounts };
}
