/**
 * Staff-facing customer workspace (CRM).
 *
 * Presents three kinds of contacts without ever creating an account (login
 * credential) on read:
 *  - `crm`:    an explicit CustomerRecord already saved by staff.
 *  - `account`: a registered user with no linked CustomerRecord yet.
 *  - `guest`:  a guest-order contact (no userId/customerId) grouped by exact
 *              normalized phone, for staff lookup only.
 *
 * Group assignment (New/Returning/Wholesale/VIP) is always manual and
 * version-checked. Nothing here merges a guest contact into an account or
 * changes ownership/access rules based on a shared phone number.
 */
import { z } from 'zod';
import { getDb } from './db';
import {
  nextVersion, requireAuthorizedSession, requireSession, simulateNetwork,
} from './mockApiCore';
import { useAuthStore } from '../store/authStore';
import {
  runOperation, validate, identifier, text, requireVersion,
} from './operationCore';
import { normalizePhoneDigits } from '../lib/contact';
import type { WholesaleTierInput } from '../lib/pricing';
import {
  ApiError,
  type Address,
  type ChatConversation,
  type CustomerGroup,
  type CustomerRecord,
  type FinancialAdjustment,
  type Order,
  type ReturnRecord,
  type StoreSettings,
  type StoredUser,
} from './types';

/* ─── View types ───────────────────────────────────────────────────────── */

export type CustomerSource = 'crm' | 'account' | 'guest';

export type CustomerListItem = {
  /** CRM record id, or a synthesized "acc:<userId>" / "guest:<digits>" preview id. */
  id: string;
  name: string;
  phone: string;
  email?: string;
  group?: CustomerGroup;
  source: CustomerSource;
  userId?: string;
  /** True when a real, editable CustomerRecord backs this row. */
  linked: boolean;
  orderCount: number;
  lastOrderAt?: string;
  version?: number;
};

export type CustomerProfile = CustomerListItem & {
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
  orders: Array<Pick<Order, 'id' | 'status' | 'paymentStatus' | 'total' | 'createdAt'>>;
  deliveredCount: number;
  completedPurchaseCount: number;
  netCompletedTotal: number;
  aov: number;
  /** Number of orders AOV is divided by — surfaced alongside aov in the UI. */
  aovDenominator: number;
  addresses: Address[];
  returns: Array<Pick<ReturnRecord, 'id' | 'orderId' | 'status' | 'refundStatus' | 'createdAt'>>;
  conversations: Array<Pick<ChatConversation, 'id' | 'status' | 'visitorName' | 'lastMessageAt'>>;
};

/* ─── Schemas ──────────────────────────────────────────────────────────── */

const customerSaveSchema = z.object({
  id: identifier.optional(),
  name: text(160).refine((v) => v.trim().length >= 2, 'Min 2 characters'),
  phone: text(40),
  email: z.union([z.literal(''), z.string().email().max(160)]).optional(),
  notes: text(2000).optional(),
  userId: identifier.optional(),
  group: z.enum(['new', 'returning', 'wholesale', 'vip']).optional(),
}).strict();

const customerGroupSchema = z.object({
  customerId: identifier,
  group: z.enum(['new', 'returning', 'wholesale', 'vip']),
  expectedVersion: z.number().int().positive(),
  operationId: z.string().regex(/^[a-zA-Z0-9_-]{8,100}$/),
}).strict();

export type CustomerSaveInput = z.infer<typeof customerSaveSchema>;
export type CustomerGroupInput = z.infer<typeof customerGroupSchema>;

/* ─── Internal matching helpers ────────────────────────────────────────── */

type OrderAggregate = {
  orders: Array<Pick<Order, 'id' | 'status' | 'paymentStatus' | 'total' | 'createdAt'>>;
  orderCount: number;
  lastOrderAt?: string;
};

function aggregateOrders(orders: Order[]): OrderAggregate {
  const sorted = [...orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    orders: sorted.map((o) => ({
      id: o.id, status: o.status, paymentStatus: o.paymentStatus, total: o.total, createdAt: o.createdAt,
    })),
    orderCount: sorted.length,
    lastOrderAt: sorted[0]?.createdAt,
  };
}

/**
 * An order belongs to a customer if it's explicitly linked (customerId/userId)
 * or, for guest contacts only, if its normalized phone matches exactly. Never
 * inferred from name alone.
 */
function orderMatches(order: Order, link: { customerId?: string; userId?: string; phoneDigits?: string }): boolean {
  if (link.customerId && order.customerId === link.customerId) return true;
  if (link.userId && order.userId === link.userId) return true;
  if (link.phoneDigits && !order.userId && !order.customerId && normalizePhoneDigits(order.customer.phone) === link.phoneDigits) {
    return true;
  }
  return false;
}

/** Net completed total: delivered-order sums minus confirmed refund adjustments. */
function computeNetCompleted(
  orders: Array<Pick<Order, 'id' | 'status' | 'total'>>,
  adjustments: FinancialAdjustment[],
): { completedPurchaseCount: number; netCompletedTotal: number; refundTotal: number } {
  const delivered = orders.filter((o) => o.status === 'delivered');
  const deliveredIds = new Set(delivered.map((o) => o.id));
  const gross = delivered.reduce((sum, o) => sum + o.total, 0);
  const refundTotal = adjustments
    .filter((a) => deliveredIds.has(a.orderId) && a.kind === 'refund_recorded')
    .reduce((sum, a) => sum + a.amount, 0);
  return {
    completedPurchaseCount: delivered.length,
    netCompletedTotal: Math.max(0, gross - refundTotal),
    refundTotal,
  };
}

/* ─── Pricing-group resolution (Run C) ────────────────────────────────── */

export type PricingGroup = 'wholesale' | 'vip';

/**
 * Narrow a customer's CRM group to a wholesale pricing tier. `new`,
 * `returning`, empty and unlinked records all yield `undefined` so base
 * catalog pricing applies. Never inspects a name or phone.
 */
export function pricingGroupFromRecord(
  record?: { group?: CustomerGroup } | null,
): PricingGroup | undefined {
  return record?.group === 'wholesale' || record?.group === 'vip' ? record.group : undefined;
}

/**
 * Read the wholesale tier for a logged-in account on a read path. Returns
 * `undefined` when the account has no linked, group-tagged CustomerRecord.
 * Order-commit callers instead read the `by-user` index inside their own
 * transaction and reuse {@link pricingGroupFromRecord}.
 */
export async function getPricingGroupForUser(
  userId: string | undefined,
): Promise<PricingGroup | undefined> {
  if (!userId) return undefined;
  const db = await getDb();
  const record = (await db.getFromIndex('customers', 'by-user', userId)) as
    | CustomerRecord
    | undefined;
  return pricingGroupFromRecord(record);
}

/**
 * Public-facing read of the current session's wholesale tier. Guests receive
 * `undefined`; staff accounts only receive a tier when they are explicitly
 * linked to a group-tagged CustomerRecord. Never exposes other customers.
 */
export async function getCustomerPricingGroup(): Promise<{
  group: PricingGroup | undefined;
}> {
  await simulateNetwork(false);
  if (!useAuthStore.getState().token) return { group: undefined };
  let userId: string;
  try {
    ({ user: { id: userId } } = await requireSession());
  } catch {
    return { group: undefined };
  }
  return { group: await getPricingGroupForUser(userId) };
}

/**
 * Build the pricing-engine `tier` argument for a user from current settings.
 * Returns `undefined` when the account is not tier-tagged or either percentage
 * is missing, so callers pass nothing and base catalog pricing applies. Used by
 * the money-authoritative server paths (cart validation, checkout preview,
 * order commit) which start from the raw stored product and apply the tier
 * exactly once.
 */
export async function getWholesaleTierForUser(
  userId: string | undefined,
  settings: Pick<StoreSettings, 'wholesaleDiscountPercent' | 'vipDiscountPercent' | 'volumeTiers'>,
): Promise<WholesaleTierInput | undefined> {
  const group = await getPricingGroupForUser(userId);
  if (!group) return undefined;
  return {
    group,
    wholesalePercent: settings.wholesaleDiscountPercent,
    vipPercent: settings.vipDiscountPercent,
    volumeTiers: settings.volumeTiers,
  };
}

/* ─── Queries ──────────────────────────────────────────────────────────── */

export async function adminListCustomers(params?: { q?: string; group?: CustomerGroup }): Promise<CustomerListItem[]> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();

  const [records, users, orders] = await Promise.all([
    db.getAll('customers') as Promise<CustomerRecord[]>,
    db.getAll('users') as Promise<StoredUser[]>,
    db.getAll('orders') as Promise<Order[]>,
  ]);

  const crmUserIds = new Set(records.map((r) => r.userId).filter(Boolean) as string[]);
  const crmPhoneKeys = new Set(records.map((r) => normalizePhoneDigits(r.phone)).filter(Boolean));

  const items: CustomerListItem[] = [];

  for (const record of records) {
    const agg = aggregateOrders(orders.filter((o) => orderMatches(o, {
      customerId: record.id, userId: record.userId,
    })));
    items.push({
      id: record.id,
      name: record.name,
      phone: record.phone,
      email: record.email || undefined,
      group: record.group,
      source: 'crm',
      userId: record.userId,
      linked: true,
      orderCount: agg.orderCount,
      lastOrderAt: agg.lastOrderAt,
      version: record.version,
    });
  }

  // Registered accounts not yet represented by a CRM record.
  for (const user of users.filter((u) => u.role === 'customer' && !crmUserIds.has(u.id))) {
    const agg = aggregateOrders(orders.filter((o) => orderMatches(o, { userId: user.id })));
    items.push({
      id: `acc:${user.id}`,
      name: user.name,
      phone: user.phone,
      email: user.email || undefined,
      source: 'account',
      userId: user.id,
      linked: false,
      orderCount: agg.orderCount,
      lastOrderAt: agg.lastOrderAt,
    });
  }

  // Guest-order contacts, grouped by exact normalized phone, not already covered.
  const guestOrdersByPhone = new Map<string, Order[]>();
  for (const order of orders) {
    if (order.userId || order.customerId) continue;
    const key = normalizePhoneDigits(order.customer.phone);
    if (!key || crmPhoneKeys.has(key)) continue;
    const bucket = guestOrdersByPhone.get(key) ?? [];
    bucket.push(order);
    guestOrdersByPhone.set(key, bucket);
  }
  for (const [phoneDigits, guestOrders] of guestOrdersByPhone) {
    const agg = aggregateOrders(guestOrders);
    const representative = guestOrders.find((o) => o.customer.email) ?? guestOrders[0];
    items.push({
      id: `guest:${phoneDigits}`,
      name: representative.customer.name,
      phone: representative.customer.phone,
      email: representative.customer.email || undefined,
      source: 'guest',
      linked: false,
      orderCount: agg.orderCount,
      lastOrderAt: agg.lastOrderAt,
    });
  }

  let filtered = items;
  if (params?.group) filtered = filtered.filter((c) => c.group === params.group);
  if (params?.q) {
    const q = params.q.toLowerCase().trim();
    const qDigits = normalizePhoneDigits(params.q);
    filtered = filtered.filter((c) =>
      c.name.toLowerCase().includes(q) ||
      c.email?.toLowerCase().includes(q) ||
      (qDigits && normalizePhoneDigits(c.phone) === qDigits) ||
      c.phone.toLowerCase().includes(q) ||
      c.id.toLowerCase().includes(q)
    );
  }

  return filtered.sort((a, b) => (b.lastOrderAt ?? '').localeCompare(a.lastOrderAt ?? ''));
}

export async function adminGetCustomer(id: string): Promise<CustomerProfile> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin', 'manager']);
  validate(identifier, id);
  const db = await getDb();

  const [records, users, orders, adjustments, returns, conversations, addresses] = await Promise.all([
    db.getAll('customers') as Promise<CustomerRecord[]>,
    db.getAll('users') as Promise<StoredUser[]>,
    db.getAll('orders') as Promise<Order[]>,
    db.getAll('financialAdjustments') as Promise<FinancialAdjustment[]>,
    db.getAll('returns') as Promise<ReturnRecord[]>,
    db.getAll('chatConversations') as Promise<ChatConversation[]>,
    db.getAll('addresses') as Promise<Address[]>,
  ]);

  let list: CustomerListItem & Partial<Pick<CustomerProfile, 'notes' | 'createdAt' | 'updatedAt'>>;
  let link: { customerId?: string; userId?: string; phoneDigits?: string };

  const record = records.find((r) => r.id === id);
  if (record) {
    link = { customerId: record.id, userId: record.userId };
    list = {
      id: record.id, name: record.name, phone: record.phone, email: record.email || undefined,
      group: record.group, source: 'crm', userId: record.userId, linked: true,
      orderCount: 0, version: record.version,
      notes: record.notes, createdAt: record.createdAt, updatedAt: record.updatedAt,
    };
  } else if (id.startsWith('acc:')) {
    const userId = id.slice(4);
    const user = users.find((u) => u.id === userId);
    if (!user) throw new ApiError(404, 'NOT_FOUND', 'Customer not found');
    link = { userId: user.id };
    list = {
      id, name: user.name, phone: user.phone, email: user.email || undefined,
      source: 'account', userId: user.id, linked: false, orderCount: 0,
    };
  } else if (id.startsWith('guest:')) {
    const phoneDigits = id.slice(6);
    const guestOrders = orders.filter((o) => !o.userId && !o.customerId && normalizePhoneDigits(o.customer.phone) === phoneDigits);
    const representative = guestOrders.find((o) => o.customer.email) ?? guestOrders[0];
    if (!representative) throw new ApiError(404, 'NOT_FOUND', 'Customer not found');
    link = { phoneDigits };
    list = {
      id, name: representative.customer.name, phone: representative.customer.phone,
      email: representative.customer.email || undefined, source: 'guest', linked: false, orderCount: 0,
    };
  } else {
    throw new ApiError(404, 'NOT_FOUND', 'Customer not found');
  }

  const matchedOrders = orders.filter((o) => orderMatches(o, link));
  const agg = aggregateOrders(matchedOrders);
  const { completedPurchaseCount, netCompletedTotal } = computeNetCompleted(agg.orders, adjustments);

  const orderIds = new Set(agg.orders.map((o) => o.id));
  const customerReturns = returns.filter((r) => orderIds.has(r.orderId));
  // Explicitly associated communication only: chat conversations linked by a
  // real userId. Never matched by name alone.
  const customerConversations = link.userId
    ? conversations.filter((c) => c.userId === link.userId)
    : [];
  // Saved addresses exist only for linked accounts.
  const customerAddresses = link.userId ? addresses.filter((a) => a.userId === link.userId) : [];

  return {
    ...list,
    orderCount: agg.orderCount,
    lastOrderAt: agg.lastOrderAt,
    orders: agg.orders,
    deliveredCount: agg.orders.filter((o) => o.status === 'delivered').length,
    completedPurchaseCount,
    netCompletedTotal,
    aov: completedPurchaseCount > 0 ? Math.round(netCompletedTotal / completedPurchaseCount) : 0,
    aovDenominator: completedPurchaseCount,
    addresses: customerAddresses,
    returns: customerReturns.map((r) => ({
      id: r.id, orderId: r.orderId, status: r.status, refundStatus: r.refundStatus, createdAt: r.createdAt,
    })),
    conversations: customerConversations.map((c) => ({
      id: c.id, status: c.status, visitorName: c.visitorName, lastMessageAt: c.lastMessageAt,
    })),
  };
}

/* ─── Mutations ────────────────────────────────────────────────────────── */

export async function adminSaveCustomer(
  input: { operationId: string; expectedVersion?: number; id?: string; customer: CustomerSaveInput },
): Promise<{ value: CustomerRecord; replayed: boolean; productIds: string[] }> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const payload = validate(customerSaveSchema, input.customer);

  return runOperation<CustomerRecord>(
    db, user, 'customer_save',
    { operationId: input.operationId, expectedVersion: input.expectedVersion },
    { id: input.id, payload },
    async (tx, nowIso) => {
      if (payload.userId) {
        const existing = (await tx.objectStore('customers').index('by-user').get(payload.userId)) as CustomerRecord | undefined;
        if (existing && existing.id !== (input.id ?? '')) {
          throw new ApiError(409, 'CUSTOMER_ALREADY_LINKED', 'This account is already linked to another customer record');
        }
      }
      const previous = input.id ? (await tx.objectStore('customers').get(input.id)) as CustomerRecord | undefined : undefined;
      if (input.id && !previous) throw new ApiError(404, 'NOT_FOUND', 'Customer not found');
      if (previous) requireVersion(previous, input.expectedVersion);

      const value: CustomerRecord = {
        id: previous?.id ?? payload.id ?? `cus-${crypto.randomUUID()}`,
        userId: payload.userId,
        name: payload.name.trim(),
        phone: payload.phone.trim(),
        email: payload.email?.trim() ?? '',
        notes: payload.notes?.trim() ?? '',
        group: payload.group,
        version: previous ? nextVersion(previous.version) : 1,
        createdAt: previous?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };
      await tx.objectStore('customers').put(value);
      return { value, entityId: value.id };
    },
  );
}

export async function adminAssignCustomerGroup(
  rawInput: unknown,
): Promise<{ value: CustomerRecord; replayed: boolean; productIds: string[] }> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const input = validate(customerGroupSchema, rawInput) as CustomerGroupInput;

  return runOperation<CustomerRecord>(
    db, user, 'customer_group',
    { operationId: input.operationId, expectedVersion: input.expectedVersion },
    input,
    async (tx, nowIso) => {
      const record = (await tx.objectStore('customers').get(input.customerId)) as CustomerRecord | undefined;
      if (!record) throw new ApiError(404, 'NOT_FOUND', 'Customer not found');
      requireVersion(record, input.expectedVersion);
      const updated: CustomerRecord = {
        ...record,
        group: input.group,
        version: nextVersion(record.version),
        updatedAt: nowIso,
      };
      await tx.objectStore('customers').put(updated);
      return { value: updated, entityId: updated.id };
    },
  );
}
