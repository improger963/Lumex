import { REGIONS } from '../lib/constants';
import { useAuthStore } from '../store/authStore';
import { getDb } from './db';
import { ensureSeeded } from './seed';
import {
  ApiError,
  type AdminOrdersParams,
  type AdminStats,
  type AdminUsersParams,
  type AuthResponse,
  type Brand,
  type Category,
  type Coupon,
  type CouponPayload,
  type CreateOrderPayload,
  type GetProductsParams,
  type Order,
  type OrderItem,
  type OrderStatus,
  type Paginated,
  type Product,
  type ProductPayload,
  type RegisterPayload,
  type StoredUser,
  type User,
  type UserRole,
} from './types';

const RANDOM_ERROR_RATE = 0.05;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function simulateNetwork(allowError = true): Promise<void> {
  await ensureSeeded();
  const delay = 200 + Math.floor(Math.random() * 201); // 200–400ms
  await sleep(delay);
  if (allowError && Math.random() < RANDOM_ERROR_RATE) {
    throw new ApiError(
      503,
      'TRANSIENT_ERROR',
      'Temporary network error. Please retry.',
    );
  }
}

function stripPassword(user: StoredUser): User {
  const { passwordHash: _ignored, ...safeUser } = user;
  return safeUser;
}

function normalizePhoneDigits(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('0') && digits.length === 9) {
    return `374${digits.slice(1)}`;
  }
  return digits;
}

function requireRole(allowed: UserRole[]): User {
  const { user, role } = useAuthStore.getState();
  if (!user || !role) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Authentication required');
  }
  if (!allowed.includes(role)) {
    throw new ApiError(403, 'FORBIDDEN', 'Insufficient permissions');
  }
  return user;
}

function paginate<T>(items: T[], page = 1, pageSize = 20): Paginated<T> {
  const safePageSize = Math.max(1, Math.min(100, pageSize));
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / safePageSize));
  const safePage = Math.max(1, Math.min(totalPages, page));
  const start = (safePage - 1) * safePageSize;
  return {
    items: items.slice(start, start + safePageSize),
    total,
    page: safePage,
    pageSize: safePageSize,
    totalPages,
  };
}

function filterAndSortProducts(
  all: Product[],
  params: GetProductsParams = {},
): Product[] {
  const {
    q,
    categoryId,
    categoryIds,
    brandId,
    brandIds,
    minPrice,
    maxPrice,
    inStock,
    sort = 'new',
    activeOnly = true,
  } = params;

  const query = q?.trim().toLowerCase();

  const filtered = all.filter((p) => {
    if (activeOnly && !p.active) return false;
    if (categoryId && p.categoryId !== categoryId) return false;
    if (categoryIds && categoryIds.length > 0 && !categoryIds.includes(p.categoryId)) {
      return false;
    }
    if (brandId && p.brandId !== brandId) return false;
    if (brandIds && brandIds.length > 0 && !brandIds.includes(p.brandId)) {
      return false;
    }
    if (inStock && p.stock <= 0) return false;
    if (typeof minPrice === 'number' && p.price < minPrice) return false;
    if (typeof maxPrice === 'number' && p.price > maxPrice) return false;
    if (query) {
      const hay = [
        p.name.hy,
        p.name.ru,
        p.description.hy,
        p.description.ru,
        p.sku,
        p.slug,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    switch (sort) {
      case 'price_asc':
        return a.price - b.price;
      case 'price_desc':
        return b.price - a.price;
      case 'name':
        return a.name.hy.localeCompare(b.name.hy, 'hy');
      case 'new':
      default:
        return (
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
    }
  });

  return filtered;
}

// ---------------- PUBLIC CATALOG ----------------

export async function getProducts(
  params: GetProductsParams = {},
): Promise<Paginated<Product>> {
  await simulateNetwork();
  const db = await getDb();
  const all = await db.getAll('products');
  const filtered = filterAndSortProducts(all, {
    ...params,
    activeOnly: params.activeOnly ?? true,
  });
  return paginate(filtered, params.page ?? 1, params.pageSize ?? 24);
}

export async function getProduct(slug: string): Promise<Product> {
  await simulateNetwork();
  const db = await getDb();
  const product = await db.getFromIndex('products', 'by-slug', slug);
  if (!product) {
    throw new ApiError(404, 'NOT_FOUND', `Product "${slug}" not found`);
  }
  return product;
}

export async function getCategories(): Promise<Category[]> {
  await simulateNetwork();
  const db = await getDb();
  return db.getAll('categories');
}

export async function getBrands(): Promise<Brand[]> {
  await simulateNetwork();
  const db = await getDb();
  return db.getAll('brands');
}

export async function getRelatedProducts(
  productId: string,
  limit = 4,
): Promise<Product[]> {
  await simulateNetwork();
  const db = await getDb();
  const target = await db.get('products', productId);
  if (!target) {
    throw new ApiError(404, 'NOT_FOUND', 'Product not found');
  }
  const all = await db.getAll('products');
  const candidates = all.filter(
    (p) => p.active && p.id !== productId && p.categoryId === target.categoryId,
  );
  const fallback = all.filter(
    (p) => p.active && p.id !== productId && p.categoryId !== target.categoryId,
  );
  return [...candidates, ...fallback].slice(0, limit);
}

// ---------------- PUBLIC ORDERS ----------------

export async function validateCoupon(
  code: string,
  subtotal: number,
): Promise<{
  valid: boolean;
  type?: 'percent' | 'fixed';
  value?: number;
  discount?: number;
  reason?: 'invalid' | 'expired' | 'min_subtotal';
}> {
  await simulateNetwork();
  const db = await getDb();
  const cleanCode = code.trim().toUpperCase();
  const coupon = await db.getFromIndex('coupons', 'by-code', cleanCode);
  if (!coupon || !coupon.active) {
    return { valid: false, reason: 'invalid' };
  }
  const now = Date.now();
  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < now) {
    return { valid: false, reason: 'expired' };
  }
  if (coupon.minSubtotal && subtotal < coupon.minSubtotal) {
    return { valid: false, reason: 'min_subtotal' };
  }
  const discount =
    coupon.type === 'percent'
      ? Math.round((subtotal * coupon.value) / 100)
      : Math.min(subtotal, coupon.value);
  return {
    valid: true,
    type: coupon.type,
    value: coupon.value,
    discount,
  };
}

export async function createOrder(
  payload: CreateOrderPayload,
): Promise<Order> {
  await simulateNetwork();
  if (!payload.items || payload.items.length === 0) {
    throw new ApiError(400, 'EMPTY_ORDER', 'Order must contain at least 1 item');
  }

  const db = await getDb();
  const resolvedItems: OrderItem[] = [];
  const productsToUpdate: Product[] = [];

  for (const reqItem of payload.items) {
    if (reqItem.qty <= 0) {
      throw new ApiError(400, 'INVALID_QTY', 'Quantity must be positive');
    }
    const product = await db.get('products', reqItem.productId);
    if (!product || !product.active) {
      throw new ApiError(
        400,
        'PRODUCT_UNAVAILABLE',
        `Product ${reqItem.productId} is unavailable`,
      );
    }
    if (product.stock < reqItem.qty) {
      throw new ApiError(
        409,
        'OUT_OF_STOCK',
        `Insufficient stock for ${product.sku}`,
        { productId: product.id, available: product.stock },
      );
    }
    // Always recompute price from stored product
    resolvedItems.push({
      productId: product.id,
      name: product.name,
      price: product.price,
      qty: reqItem.qty,
    });
    productsToUpdate.push({
      ...product,
      stock: product.stock - reqItem.qty,
    });
  }

  const subtotal = resolvedItems.reduce(
    (sum, item) => sum + item.price * item.qty,
    0,
  );

  const regionObj = REGIONS.find((r) => r.id === payload.shipping.region);
  const shippingCost =
    payload.shipping.method === 'pickup'
      ? 0
      : !regionObj
        ? 2500
        : regionObj.freeAbove && subtotal >= regionObj.freeAbove
          ? 0
          : regionObj.shippingCost;

  let discount = 0;
  let appliedCoupon: string | undefined;
  let couponRejected = false;

  if (payload.couponCode?.trim()) {
    const code = payload.couponCode.trim().toUpperCase();
    const validation = await validateCoupon(code, subtotal);
    if (validation.valid && validation.discount !== undefined) {
      discount = validation.discount;
      appliedCoupon = code;
    } else {
      couponRejected = true;
    }
  }

  const total = Math.max(0, subtotal - discount + shippingCost);
  const existingOrders = await db.count('orders');
  const orderId = `ORD-${10001 + existingOrders}`;

  const order: Order = {
    id: orderId,
    items: resolvedItems,
    customer: {
      name: payload.customer.name.trim(),
      phone: payload.customer.phone.trim(),
      email: payload.customer.email?.trim() || undefined,
    },
    shipping: {
      region: payload.shipping.region,
      city: payload.shipping.city.trim(),
      address: payload.shipping.address.trim(),
      method: payload.shipping.method,
      cost: shippingCost,
    },
    payment: payload.payment,
    subtotal,
    discount,
    total,
    couponCode: appliedCoupon,
    couponRejected: couponRejected || undefined,
    status: 'new',
    createdAt: new Date().toISOString(),
    note: payload.note?.trim() || undefined,
  };

  const tx = db.transaction(['orders', 'products'], 'readwrite');
  await tx.objectStore('orders').put(order);
  for (const updatedProduct of productsToUpdate) {
    await tx.objectStore('products').put(updatedProduct);
  }
  await tx.done;

  return order;
}

/**
 * Retrieves an order by ID and phone verification.
 * Verification rule: matches if the normalized full phone matches OR
 * if at least 4 digits are provided and the stored phone ends with those 4 digits.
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
    inputDigits.length >= 4 &&
    storedDigits.endsWith(inputDigits.slice(-4));

  if (!exactMatch && !last4Match) {
    throw new ApiError(403, 'PHONE_MISMATCH', 'Phone number does not match order');
  }

  return order;
}

// ---------------- AUTH (MOCK) ----------------

export async function login(
  email: string,
  password: string,
): Promise<AuthResponse> {
  await simulateNetwork();
  const db = await getDb();
  const user = await db.getFromIndex(
    'users',
    'by-email',
    email.trim().toLowerCase(),
  );
  if (!user || user.passwordHash !== password) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }
  const safeUser = stripPassword(user);
  const token = `mock-token-${safeUser.id}-${Date.now()}`;
  return { user: safeUser, token };
}

export async function register(payload: RegisterPayload): Promise<AuthResponse> {
  await simulateNetwork();
  const db = await getDb();
  const email = payload.email.trim().toLowerCase();
  const existing = await db.getFromIndex('users', 'by-email', email);
  if (existing) {
    throw new ApiError(409, 'EMAIL_EXISTS', 'Email is already registered');
  }

  const newUser: StoredUser = {
    id: `user-${Date.now()}`,
    name: payload.name.trim(),
    email,
    phone: payload.phone.trim(),
    role: 'customer',
    passwordHash: payload.password,
    createdAt: new Date().toISOString(),
  };

  await db.put('users', newUser);
  const safeUser = stripPassword(newUser);
  const token = `mock-token-${safeUser.id}-${Date.now()}`;
  return { user: safeUser, token };
}

export async function me(): Promise<User | null> {
  await simulateNetwork(false);
  const { user, token } = useAuthStore.getState();
  if (!user || !token) return null;
  const db = await getDb();
  const stored = await db.get('users', user.id);
  return stored ? stripPassword(stored) : null;
}

export async function logout(): Promise<void> {
  await simulateNetwork(false);
  useAuthStore.getState().logout();
}

// ---------------- CUSTOMER ACCOUNT ----------------

export async function getMyOrders(): Promise<Order[]> {
  await simulateNetwork();
  const { user } = useAuthStore.getState();
  if (!user) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Please log in to view orders');
  }
  const db = await getDb();
  const allOrders = await db.getAll('orders');
  const userDigits = normalizePhoneDigits(user.phone);
  return allOrders
    .filter(
      (o) =>
        o.customer.email?.toLowerCase() === user.email.toLowerCase() ||
        normalizePhoneDigits(o.customer.phone) === userDigits,
    )
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
}

// ---------------- ADMIN ----------------

export async function adminGetProducts(
  params: GetProductsParams = {},
): Promise<Paginated<Product>> {
  await simulateNetwork();
  requireRole(['admin', 'manager']);
  const db = await getDb();
  const all = await db.getAll('products');
  const filtered = filterAndSortProducts(all, {
    ...params,
    activeOnly: params.activeOnly ?? false,
  });
  return paginate(filtered, params.page ?? 1, params.pageSize ?? 20);
}

export async function adminCreateProduct(
  payload: ProductPayload,
): Promise<Product> {
  await simulateNetwork();
  requireRole(['admin', 'manager']);
  const db = await getDb();
  const existingSlug = await db.getFromIndex('products', 'by-slug', payload.slug);
  if (existingSlug) {
    throw new ApiError(409, 'SLUG_EXISTS', 'Product slug already exists');
  }

  const product: Product = {
    ...payload,
    id: `prod-${Date.now()}`,
    createdAt: new Date().toISOString(),
  };
  await db.put('products', product);
  return product;
}

export async function adminUpdateProduct(
  id: string,
  payload: Partial<ProductPayload>,
): Promise<Product> {
  await simulateNetwork();
  requireRole(['admin', 'manager']);
  const db = await getDb();
  const existing = await db.get('products', id);
  if (!existing) {
    throw new ApiError(404, 'NOT_FOUND', 'Product not found');
  }
  const updated: Product = {
    ...existing,
    ...payload,
    id: existing.id,
    createdAt: existing.createdAt,
  };
  await db.put('products', updated);
  return updated;
}

export async function adminDeleteProduct(id: string): Promise<void> {
  await simulateNetwork();
  requireRole(['admin', 'manager']);
  const db = await getDb();
  const existing = await db.get('products', id);
  if (!existing) {
    throw new ApiError(404, 'NOT_FOUND', 'Product not found');
  }
  await db.delete('products', id);
}

export async function adminToggleProduct(id: string): Promise<Product> {
  await simulateNetwork();
  requireRole(['admin', 'manager']);
  const db = await getDb();
  const existing = await db.get('products', id);
  if (!existing) {
    throw new ApiError(404, 'NOT_FOUND', 'Product not found');
  }
  const updated: Product = { ...existing, active: !existing.active };
  await db.put('products', updated);
  return updated;
}

export async function adminGetOrders(
  params: AdminOrdersParams = {},
): Promise<Paginated<Order>> {
  await simulateNetwork();
  requireRole(['admin', 'manager']);
  const db = await getDb();
  const all = await db.getAll('orders');
  const q = params.q?.trim().toLowerCase();

  const filtered = all
    .filter((order) => {
      if (params.status && order.status !== params.status) return false;
      if (q) {
        const hay = [
          order.id,
          order.customer.name,
          order.customer.phone,
          order.customer.email ?? '',
        ]
          .join(' ')
          .toLowerCase();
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

export async function adminGetOrder(id: string): Promise<Order> {
  await simulateNetwork();
  requireRole(['admin', 'manager']);
  const db = await getDb();
  const order = await db.get('orders', id);
  if (!order) {
    throw new ApiError(404, 'NOT_FOUND', 'Order not found');
  }
  return order;
}

export async function adminUpdateOrderStatus(
  id: string,
  status: OrderStatus,
  note?: string,
): Promise<Order> {
  await simulateNetwork();
  requireRole(['admin', 'manager']);
  const db = await getDb();
  const order = await db.get('orders', id);
  if (!order) {
    throw new ApiError(404, 'NOT_FOUND', 'Order not found');
  }
  const updated: Order = {
    ...order,
    status,
    note: note !== undefined ? note : order.note,
  };
  await db.put('orders', updated);
  return updated;
}

export async function adminGetUsers(
  params: AdminUsersParams = {},
): Promise<Paginated<User>> {
  await simulateNetwork();
  requireRole(['admin']);
  const db = await getDb();
  const all = await db.getAll('users');
  const q = params.q?.trim().toLowerCase();

  const filtered = all
    .map(stripPassword)
    .filter((u) => {
      if (params.role && u.role !== params.role) return false;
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

export async function adminGetCoupons(): Promise<Coupon[]> {
  await simulateNetwork();
  requireRole(['admin', 'manager']);
  const db = await getDb();
  return db.getAll('coupons');
}

export async function adminCreateCoupon(
  payload: CouponPayload,
): Promise<Coupon> {
  await simulateNetwork();
  requireRole(['admin', 'manager']);
  const db = await getDb();
  const code = payload.code.trim().toUpperCase();
  const existing = await db.getFromIndex('coupons', 'by-code', code);
  if (existing) {
    throw new ApiError(409, 'COUPON_EXISTS', 'Coupon code already exists');
  }
  const coupon: Coupon = {
    ...payload,
    code,
    id: `cpn-${Date.now()}`,
  };
  await db.put('coupons', coupon);
  return coupon;
}

export async function adminUpdateCoupon(
  id: string,
  payload: Partial<CouponPayload>,
): Promise<Coupon> {
  await simulateNetwork();
  requireRole(['admin', 'manager']);
  const db = await getDb();
  const existing = await db.get('coupons', id);
  if (!existing) {
    throw new ApiError(404, 'NOT_FOUND', 'Coupon not found');
  }
  const updated: Coupon = {
    ...existing,
    ...payload,
    code: payload.code ? payload.code.trim().toUpperCase() : existing.code,
    id: existing.id,
  };
  await db.put('coupons', updated);
  return updated;
}

export async function adminDeleteCoupon(id: string): Promise<void> {
  await simulateNetwork();
  requireRole(['admin', 'manager']);
  const db = await getDb();
  await db.delete('coupons', id);
}

export async function adminGetStats(): Promise<AdminStats> {
  await simulateNetwork();
  requireRole(['admin', 'manager']);
  const db = await getDb();
  const [orders, productsCount, usersCount] = await Promise.all([
    db.getAll('orders'),
    db.count('products'),
    db.count('users'),
  ]);

  const now = Date.now();
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const recentOrders = orders.filter(
    (o) =>
      o.status !== 'cancelled' &&
      now - new Date(o.createdAt).getTime() <= thirtyDaysMs,
  );

  const revenue30d = recentOrders.reduce((sum, o) => sum + o.total, 0);

  const dailyBuckets = new Map<string, number>();
  for (let d = 29; d >= 0; d--) {
    const day = new Date(now - d * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    dailyBuckets.set(day, 0);
  }

  for (const order of recentOrders) {
    const dayKey = order.createdAt.slice(0, 10);
    if (dailyBuckets.has(dayKey)) {
      dailyBuckets.set(dayKey, (dailyBuckets.get(dayKey) ?? 0) + order.total);
    }
  }

  const chart = Array.from(dailyBuckets.entries()).map(([date, revenue]) => ({
    date,
    revenue,
  }));

  return {
    revenue30d,
    orders30d: recentOrders.length,
    products: productsCount,
    users: usersCount,
    chart,
  };
}
