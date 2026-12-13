import { computeMargin, resolveProductPricing } from '../lib/pricing';
import { notifySessionExpired } from '../lib/queryKeys';
import { useAuthStore } from '../store/authStore';
import { generateSalt } from './crypto';
import { getDb, type LumexDB } from './db';
import type { IDBPDatabase } from 'idb';
import {
  ApiError,
  type AdminProduct,
  type AuditLogEntry,
  type Order,
  type Paginated,
  type Product,
  type PromoRule,
  type PublicProduct,
  type StockMovement,
  type StockMovementReason,
  type StoredUser,
  type User,
  type UserRole,
} from './types';

export const RANDOM_ERROR_RATE =
  import.meta.env.DEV && import.meta.env.VITE_MOCK_ERRORS === 'true' ? 0.05 : 0;
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const CANCEL_WINDOW_MS = 60 * 60 * 1000;

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function simulateNetwork(allowError = true): Promise<void> {
  const { ensureSeeded } = await import('./seed');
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

export function stripPassword(user: StoredUser): User {
  const {
    passwordHash: _hashIgnored,
    passwordSalt: _saltIgnored,
    ...safeUser
  } = user;
  return safeUser;
}

/**
 * Removes every internal cost/margin field from an order before it crosses the
 * public API boundary. Customers must never receive line costs or the finance
 * snapshot, even though both are stored for accounting.
 */
export function toPublicOrder(order: Order): Order {
  const { finance: _financeIgnored, internalNote: _internalNote, createdByStaffId: _staffId,
    customerId: _customerId, adjustmentLedger: _ledger, ...rest } = order;
  return {
    ...rest,
    items: order.items.map(({ cost: _costIgnored, ...item }) => item),
  };
}

/**
 * Staff order view. Managers keep operational data but never the finance
 * snapshot or line costs (admin-only capability).
 */
export function redactOrderForRole(order: Order, role: UserRole): Order {
  if (role === 'admin') return order;
  return { ...toPublicOrder(order), internalNote: order.internalNote,
    createdByStaffId: order.createdByStaffId, customerId: order.customerId };
}

export function toPublicProduct(
  product: Product,
  nowMs = Date.now(),
  promoRules: PromoRule[] = [],
): PublicProduct {
  const resolved = resolveProductPricing(product, nowMs, promoRules);
  const {
    cost: _costIgnored,
    markupPercent: _markupIgnored,
    internalCode: _internalCodeIgnored,
    supplierId: _supplierId,
    supplierProductCode: _supplierCode,
    discountStatus: _statusIgnored,
    discountPercent: _percentIgnored,
    ...rest
  } = resolved;
  const safe = { ...rest } as PublicProduct & {
    margin?: unknown;
    marginPercent?: unknown;
    internalCode?: unknown;
  };
  delete safe.margin;
  delete safe.marginPercent;
  delete safe.internalCode;
  return safe;
}

export function toAdminProduct(
  product: Product,
  nowMs = Date.now(),
  promoRules: PromoRule[] = [],
  canViewCost = true,
): AdminProduct {
  const resolved = resolveProductPricing(product, nowMs, promoRules);
  if (!canViewCost) {
    // Cost and margin are absent, not merely zeroed: a reader cannot mistake a
    // masked real value for a genuine zero-cost product, and no consumer can
    // accidentally re-derive the hidden numbers. Every consumer of these fields
    // is capability-gated in the UI, so nothing renders an undefined number.
    const hidden = { ...resolved } as Partial<AdminProduct>;
    delete hidden.cost;
    delete hidden.markupPercent;
    delete hidden.margin;
    delete hidden.marginPercent;
    return hidden as AdminProduct;
  }
  const { margin, marginPercent } = computeMargin(resolved.price, resolved.cost);
  return {
    ...resolved,
    margin,
    marginPercent,
  };
}

export function normalizePhoneDigits(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('0') && digits.length === 9) {
    return `374${digits.slice(1)}`;
  }
  return digits;
}

export function normalizeArmenianPhone(phone: string): string {
  const digits = normalizePhoneDigits(phone);
  return digits.startsWith('374') ? `+${digits}` : phone.trim();
}

export function isOrderOwnedByUser(
  order: Order,
  user: StoredUser | User,
): boolean {
  if (order.userId) {
    return order.userId === user.id;
  }
  return (
    normalizePhoneDigits(order.customer.phone) ===
    normalizePhoneDigits(user.phone)
  );
}

export async function requireSession() {
  const { token } = useAuthStore.getState();
  if (!token) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Authentication required');
  }
  const db = await getDb();
  const session = await db.get('sessions', token);
  if (!session) {
    useAuthStore.getState().logout();
    notifySessionExpired();
    throw new ApiError(401, 'UNAUTHORIZED', 'Session expired or invalid');
  }
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    await db.delete('sessions', token);
    useAuthStore.getState().logout();
    notifySessionExpired();
    throw new ApiError(401, 'UNAUTHORIZED', 'Session expired');
  }
  const user = await db.get('users', session.userId);
  if (!user) {
    await db.delete('sessions', token);
    useAuthStore.getState().logout();
    notifySessionExpired();
    throw new ApiError(401, 'UNAUTHORIZED', 'Account not found');
  }
  if (user.blocked) {
    await db.delete('sessions', token);
    useAuthStore.getState().logout();
    notifySessionExpired();
    throw new ApiError(403, 'USER_BLOCKED', 'Account is blocked');
  }
  const authStore = useAuthStore.getState();
  if (authStore.role !== user.role) {
    authStore.setAuth(stripPassword(user), session.token);
  }
  return { db, user, session };
}

export async function requireAuthorizedSession(allowed: UserRole[]) {
  const ctx = await requireSession();
  if (!allowed.includes(ctx.user.role)) {
    throw new ApiError(403, 'FORBIDDEN', 'Insufficient permissions');
  }
  return ctx;
}

export function nextVersion(current?: number): number {
  return (typeof current === 'number' && Number.isFinite(current) ? current : 1) + 1;
}

export function assertExpectedVersion<T extends { version?: number }>(
  existing: T,
  expectedVersion?: number,
): void {
  if (typeof expectedVersion !== 'number' || !Number.isFinite(expectedVersion)) {
    return;
  }
  const currentVersion =
    typeof existing.version === 'number' && Number.isFinite(existing.version)
      ? existing.version
      : 1;
  if (currentVersion !== expectedVersion) {
    throw new ApiError(
      409,
      'VERSION_CONFLICT',
      'This record has been modified in another session',
      {
        expectedVersion,
        currentVersion,
        latest: existing,
      },
    );
  }
}

export function paginate<T>(
  items: T[],
  page = 1,
  pageSize = 20,
): Paginated<T> {
  const safePageSize = Math.max(1, Math.min(1000, pageSize));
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

export async function recordAuditLog(
  db: IDBPDatabase<LumexDB>,
  params: {
    actor: Pick<User, 'id' | 'name' | 'role'>;
    action: string;
    entityType: string;
    entityId: string;
    summary: string;
    before?: unknown;
    after?: unknown;
  },
): Promise<void> {
  try {
    const entry: AuditLogEntry = {
      id: `audit-${Date.now()}-${generateSalt().slice(0, 6)}`,
      actorId: params.actor.id,
      actorName: params.actor.name,
      actorRole: params.actor.role,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      summary: params.summary,
      before: params.before,
      after: params.after,
      createdAt: new Date().toISOString(),
    };
    await db.put('auditLogs', entry);
  } catch {
    // audit logging must never crash primary transaction if store unavailable in partial test mocks
  }
}

export function buildStockMovementEntry(params: {
  product: Product;
  delta: number;
  previousStock: number;
  nextStock: number;
  reason: StockMovementReason;
  refOrderId?: string;
  actorId?: string;
  actorName?: string;
  note?: string;
  variantId?: string;
  createdAt?: string;
}): StockMovement {
  return {
    id: `stk-${Date.now()}-${generateSalt().slice(0, 6)}`,
    productId: params.product.id,
    sku: params.product.sku,
    productName: params.product.name,
    delta: params.delta,
    previousStock: params.previousStock,
    nextStock: params.nextStock,
    reason: params.reason,
    refOrderId: params.refOrderId,
    actorId: params.actorId,
    actorName: params.actorName,
    note: params.note,
    ...(params.variantId ? { variantId: params.variantId } : {}),
    createdAt: params.createdAt ?? new Date().toISOString(),
  };
}
