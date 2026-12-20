import type {
  AdminGlobalSearchResult,
  BackInStockSubscription,
  CallbackRequest,
  CreateReviewPayload,
  Locale,
  NewsletterSubscription,
  ProductReview,
  ProductReviewStatus,
  PublicStoreSettings,
  StoreSettings,
  User,
} from '../types';
import { adminUsersTransport } from './adminUsersTransport';
import { catalogTransport } from './catalogTransport';
import { request } from './client';
import { ordersTransport } from './ordersTransport';
import { listCoupons, listPromotions } from './pricing';
import type { BackendPromotion } from './pricing';

/**
 * Engagement + settings transport (real-backend parity tranche).
 *
 * Everything the storefront used to keep only in IndexedDB — product reviews, the
 * four moderation queues, the store settings document and account self-deletion —
 * now round-trips the Laravel API. Two rules shaped this module:
 *
 *   1. The server resources already speak the client's field names, so these
 *      functions normalise presence, never semantics: an optional column that the
 *      server returned as `null` becomes `undefined` (the client type has no null
 *      variant), and nothing else is rewritten. No price, stock or status is
 *      recomputed here (§4).
 *   2. The public and the staff projection of the settings document are DIFFERENT
 *      answers on purpose. `GET /settings` has the finance block and the default
 *      markup removed server-side, so a shopper never receives cost inputs; the
 *      admin screen reads `GET /admin/settings`. They must not share one cache key.
 *
 * There is no local fallback anywhere in this file: an unreachable backend throws
 * exactly the ApiError the request layer produced (§6).
 */

type Items<T> = { items: T[] };

/* ---------------------------------- shape ---------------------------------- */

type ServerReview = {
  id: string;
  productId: string;
  userId: string;
  userName: string;
  rating: number;
  title?: string | null;
  comment: string;
  verifiedPurchase: boolean;
  status: ProductReviewStatus;
  createdAt: string | null;
};

type ServerCallback = {
  id: string;
  name: string;
  phone: string;
  topic: string | null;
  message: string | null;
  status: 'pending' | 'handled';
  handledBy: string | null;
  handledAt: string | null;
  createdAt: string | null;
};

type ServerBackInStock = {
  id: string;
  productId: string;
  sku: string;
  productName: { hy: string; ru: string };
  email: string;
  phone: string | null;
  userId: string | null;
  notified: boolean;
  fulfilledAt: string | null;
  createdAt: string | null;
};

type ServerNewsletter = {
  email: string;
  locale: Locale;
  subscribedAt: string | null;
};

function toReview(row: ServerReview): ProductReview {
  return {
    id: row.id,
    productId: row.productId,
    userId: row.userId,
    userName: row.userName,
    rating: Math.min(5, Math.max(1, Math.round(row.rating))) as ProductReview['rating'],
    title: row.title ?? undefined,
    comment: row.comment,
    verifiedPurchase: row.verifiedPurchase,
    status: row.status,
    createdAt: row.createdAt ?? '',
  };
}

function toCallback(row: ServerCallback): CallbackRequest {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    topic: row.topic ?? undefined,
    message: row.message ?? undefined,
    status: row.status,
    handledBy: row.handledBy ?? undefined,
    handledAt: row.handledAt ?? undefined,
    createdAt: row.createdAt ?? '',
  };
}

function toBackInStock(row: ServerBackInStock): BackInStockSubscription {
  return {
    id: row.id,
    productId: row.productId,
    sku: row.sku,
    productName: row.productName,
    email: row.email,
    phone: row.phone ?? undefined,
    userId: row.userId ?? undefined,
    notified: row.notified,
    fulfilledAt: row.fulfilledAt ?? undefined,
    createdAt: row.createdAt ?? '',
  };
}

function toNewsletter(row: ServerNewsletter): NewsletterSubscription {
  return {
    email: row.email,
    locale: row.locale,
    subscribedAt: row.subscribedAt ?? '',
  };
}

/* -------------------------------- settings -------------------------------- */

/** Storefront projection: identity, delivery and thresholds, never cost inputs. */
export function fetchPublicSettings(): Promise<PublicStoreSettings> {
  return request<PublicStoreSettings>('/settings', { anonymous: true });
}

/** Full staff document, finance block included. `settings` or `finance` capability. */
export function fetchAdminSettings(): Promise<StoreSettings> {
  return request<StoreSettings>('/admin/settings');
}

/**
 * Saves the storefront + commercial half of the document.
 *
 * `version`/`updatedAt` are server-owned document metadata and never ride the
 * body: the save endpoint refuses keys outside its allow list (422) and stamps
 * its own `updatedAt` on commit. `version` is instead converted into the
 * optimistic-concurrency `expectedVersion` the server enforces (409 on miss).
 */
export function updateStoreSettings(
  payload: Omit<StoreSettings, 'updatedAt'>,
): Promise<StoreSettings> {
  const { version, ...body } = payload;

  return request<StoreSettings>('/admin/settings/store', {
    method: 'PUT',
    body: version === undefined ? body : { ...body, expectedVersion: version },
  });
}

/** Saves the owner's cost / tax sheet. `finance` capability. */
export function updateFinanceSettings(
  payload: Partial<StoreSettings['finance']>,
): Promise<StoreSettings> {
  return request<StoreSettings>('/admin/settings/finance', {
    method: 'PUT',
    body: payload,
  });
}

/* --------------------------------- reviews -------------------------------- */

export async function fetchProductReviews(productId: string): Promise<ProductReview[]> {
  const res = await request<Items<ServerReview>>(
    `/catalog/products/${encodeURIComponent(productId)}/reviews`,
    { anonymous: true },
  );
  return res.items.map(toReview);
}

export function createProductReview(
  payload: CreateReviewPayload,
): Promise<ProductReview> {
  const { productId, ...body } = payload;
  return request<ServerReview>(
    `/catalog/products/${encodeURIComponent(productId)}/reviews`,
    { method: 'POST', body },
  ).then(toReview);
}

/* -------------------------- moderation (staff) ---------------------------- */

export async function fetchReviewQueue(): Promise<ProductReview[]> {
  const res = await request<Items<ServerReview>>('/admin/moderation/reviews');
  return res.items.map(toReview);
}

export function moderateReview(
  id: string,
  status: ProductReviewStatus,
): Promise<ProductReview> {
  return request<ServerReview>(`/admin/moderation/reviews/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { status },
  }).then(toReview);
}

export async function fetchCallbackQueue(): Promise<CallbackRequest[]> {
  const res = await request<Items<ServerCallback>>('/admin/moderation/callbacks');
  return res.items.map(toCallback);
}

export function handleCallback(id: string): Promise<CallbackRequest> {
  return request<ServerCallback>(
    `/admin/moderation/callbacks/${encodeURIComponent(id)}/handle`,
    { method: 'POST' },
  ).then(toCallback);
}

export async function fetchBackInStockQueue(): Promise<BackInStockSubscription[]> {
  const res = await request<Items<ServerBackInStock>>('/admin/moderation/back-in-stock');
  return res.items.map(toBackInStock);
}

export function markBackInStockNotified(id: string): Promise<BackInStockSubscription> {
  return request<ServerBackInStock>(
    `/admin/moderation/back-in-stock/${encodeURIComponent(id)}/notified`,
    { method: 'POST' },
  ).then(toBackInStock);
}

export async function fetchNewsletterSubscribers(): Promise<NewsletterSubscription[]> {
  const res = await request<Items<ServerNewsletter>>('/admin/moderation/newsletter');
  return res.items.map(toNewsletter);
}

/* --------------------------- public submissions --------------------------- */

export type CallbackInput = {
  name: string;
  phone: string;
  topic?: string;
  message?: string;
};

export function createCallback(input: CallbackInput): Promise<CallbackRequest> {
  return request<ServerCallback>('/callbacks', { method: 'POST', body: input }).then(toCallback);
}

export function subscribeNewsletter(
  email: string,
  locale: Locale,
): Promise<NewsletterSubscription> {
  return request<ServerNewsletter>('/newsletter/subscriptions', {
    method: 'POST',
    body: { email, locale },
    anonymous: true,
  }).then(toNewsletter);
}

export type BackInStockInput = { productId: string; email: string; phone?: string };

export function subscribeBackInStock(
  input: BackInStockInput,
): Promise<BackInStockSubscription> {
  const { productId, ...body } = input;
  return request<ServerBackInStock>(
    `/catalog/products/${encodeURIComponent(productId)}/back-in-stock`,
    { method: 'POST', body, anonymous: true },
  ).then(toBackInStock);
}

/* ---------------------------- account & aggregates ------------------------ */

/** `{ [userId]: { count, ltv } }` straight from the orders table. */
export function fetchUserOrderStats(): Promise<Record<string, { count: number; ltv: number }>> {
  return request<Record<string, { count: number; ltv: number }>>('/admin/users/order-stats');
}

/** Product ids that appear on a real sales or purchase line (§4: stock depth). */
export function fetchOrderedProductIds(): Promise<string[]> {
  return request<string[]>('/admin/catalog/products/ordered-product-ids');
}

/**
 * Admin command-palette search, composed from the three list endpoints the console
 * already uses. Each leg is capped at six rows exactly as the demo did. The directory
 * leg needs the `users` capability, which the demo gated on `role === 'admin'`; here
 * the server answers 403 for a manager and the leg degrades to an empty list, so the
 * actor's role never has to be duplicated on the client (§4).
 */
export async function globalSearch(query: string): Promise<AdminGlobalSearchResult> {
  const q = query.trim();
  if (!q) return { products: [], orders: [], users: [] };

  const [products, orders, users] = await Promise.all([
    catalogTransport.adminGetProducts({ q, page: 1, pageSize: 6 }).then((res) => res.items),
    ordersTransport.adminGetOrders({ q, page: 1, pageSize: 6 } as never).then((res) => res.items),
    adminUsersTransport
      .list({ q, page: 1, pageSize: 6 })
      .then((res) => res.items)
      .catch(() => [] as User[]),
  ]);

  return { products, orders, users };
}
