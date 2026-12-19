import type { Paginated, Query } from './inventory';
import type { CustomerGroup, OrderStatus, PaymentStatus } from '../types';
import { request } from './client';
import { orderStatus, paymentStatus } from './orders';
import { assignCustomerPricing, listCustomerPricing, revokeCustomerPricing } from './pricing';

/**
 * Backend V8.3.2 CRM transport over `/api/v1` (§3).
 *
 * Notes, tags, follow-ups and profile classification for customers. Everything
 * here is attached to an authoritative customer row; the surface reads no
 * demo data and writes no fabricated metric.
 */

export type { Paginated, Query };

/** The CRM controller wraps single rows in `{ data }`; unwrap once per adapter. */
function unwrap<T>(payload: T | { data: T }): T {
  if (payload && typeof payload === 'object' && 'data' in payload) {
    return (payload as { data: T }).data;
  }
  return payload as T;
}

// -----------------------------------------------------------------------------
// Customer directory (picker source)
// -----------------------------------------------------------------------------

export interface BackendCrmCustomerOption {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
}

/**
 * Server-side customer lookup. CRM rows key off `users.id`, so a picker must be
 * backed by real accounts — the IndexedDB customer list would offer ids that
 * belong to no server row.
 */
export function listCustomers(query: { q?: string } = {}): Promise<{ items: BackendCrmCustomerOption[] }> {
  return request('/admin/crm/customers', { query });
}

// -----------------------------------------------------------------------------
// Notes
// -----------------------------------------------------------------------------

export type BackendNoteKind = 'internal' | 'call' | 'meeting' | 'email' | 'note';

export interface BackendCustomerNote {
  id: number;
  uuid: string;
  user_id: number;
  author_id: number;
  author_name: string | null;
  kind: BackendNoteKind;
  body: string;
  is_pinned: boolean;
  pinned_at: string | null;
  created_at: string | null;
}

export function listNotes(customerId: number, query: Query = {}): Promise<Paginated<BackendCustomerNote>> {
  return request(`/admin/crm/customers/${customerId}/notes`, { query });
}

export function createNote(
  customerId: number,
  payload: { kind?: BackendNoteKind; body: string; is_pinned?: boolean },
): Promise<BackendCustomerNote> {
  return request<{ data: BackendCustomerNote }>(`/admin/crm/customers/${customerId}/notes`, {
    method: 'POST',
    body: payload,
  }).then(unwrap);
}

export function pinNote(customerId: number, noteId: number): Promise<BackendCustomerNote> {
  return request<{ data: BackendCustomerNote }>(`/admin/crm/customers/${customerId}/notes/${noteId}/pin`, {
    method: 'POST',
  }).then(unwrap);
}

export function deleteNote(customerId: number, noteId: number): Promise<void> {
  return request(`/admin/crm/customers/${customerId}/notes/${noteId}`, { method: 'DELETE' });
}

// -----------------------------------------------------------------------------
// Tags
// -----------------------------------------------------------------------------

export type BackendTagKind = 'segment' | 'preference' | 'custom';

export interface BackendCustomerTag {
  id: number;
  uuid: string;
  name: string;
  slug: string;
  color: string | null;
  kind: BackendTagKind;
  is_system: boolean;
  customers_count?: number;
}

export function listTags(): Promise<{ items: BackendCustomerTag[]; total: number }> {
  return request('/admin/crm/tags');
}

/** Tags actually assigned to one customer. */
export function listCustomerTags(customerId: number): Promise<{ items: BackendCustomerTag[]; total: number }> {
  return request(`/admin/crm/customers/${customerId}/tags`);
}

export function createTag(payload: {
  name: string;
  color?: string | null;
  kind?: BackendTagKind;
}): Promise<BackendCustomerTag> {
  return request<{ data: BackendCustomerTag }>('/admin/crm/tags', { method: 'POST', body: payload }).then(unwrap);
}

export function assignTag(customerId: number, tagId: number): Promise<BackendCustomerTag> {
  return request<{ data: BackendCustomerTag }>(`/admin/crm/customers/${customerId}/tags/${tagId}`, {
    method: 'POST',
  }).then(unwrap);
}

export function detachTag(customerId: number, tagId: number): Promise<void> {
  return request(`/admin/crm/customers/${customerId}/tags/${tagId}`, { method: 'DELETE' });
}

// -----------------------------------------------------------------------------
// Follow-ups
// -----------------------------------------------------------------------------

export type BackendFollowupKind = 'call' | 'email' | 'visit' | 'quote' | 'task';
export type BackendFollowupStatus = 'open' | 'in_progress' | 'completed' | 'cancelled';

export interface BackendCustomerFollowup {
  id: number;
  uuid: string;
  user_id: number;
  assigned_to: number | null;
  kind: BackendFollowupKind;
  subject: string;
  notes: string | null;
  due_at: string | null;
  status: BackendFollowupStatus;
  priority: number;
  completed_at: string | null;
  is_overdue: boolean;
  created_at: string | null;
  /** Present only when the server loaded the relation — never fabricated. */
  customer_name?: string | null;
  assignee_name?: string | null;
}

export function listFollowups(
  query: Query & { customer_id?: number; assigned_to?: number; status?: string; overdue?: 0 | 1 } = {},
): Promise<Paginated<BackendCustomerFollowup>> {
  return request('/admin/crm/followups', { query });
}

export function createFollowup(payload: {
  customer_id: number;
  assigned_to?: number | null;
  kind: BackendFollowupKind;
  subject: string;
  notes?: string | null;
  due_at?: string | null;
  priority?: number;
}): Promise<BackendCustomerFollowup> {
  return request<{ data: BackendCustomerFollowup }>('/admin/crm/followups', {
    method: 'POST',
    body: payload,
  }).then(unwrap);
}

export function updateFollowup(
  id: number,
  payload: Partial<{
    subject: string;
    notes: string | null;
    due_at: string | null;
    priority: number;
    status: BackendFollowupStatus;
    assigned_to: number | null;
  }>,
): Promise<BackendCustomerFollowup> {
  return request<{ data: BackendCustomerFollowup }>(`/admin/crm/followups/${id}`, { method: 'PATCH', body: payload }).then(unwrap);
}

export function deleteFollowup(id: number): Promise<void> {
  return request(`/admin/crm/followups/${id}`, { method: 'DELETE' });
}

// -----------------------------------------------------------------------------
// Profile classification
// -----------------------------------------------------------------------------

export type BackendCustomerSegment = 'retail' | 'wholesale' | 'vip' | 'business';
export type BackendLifecycleStage = 'prospect' | 'active' | 'inactive' | 'churned';

export interface BackendCustomerProfile {
  id?: number;
  user_id: number;
  segment: BackendCustomerSegment | null;
  lifecycle_stage: BackendLifecycleStage | null;
  manager_id: number | null;
  company_name: string | null;
  tax_id: string | null;
  last_contacted_at: string | null;
  /** Aggregated from real order rows; absent on a PATCH echo. */
  order_count?: number | null;
  lifetime_value_minor?: number | null;
}

export function getProfile(customerId: number): Promise<BackendCustomerProfile> {
  return request<{ data: BackendCustomerProfile }>(`/admin/crm/customers/${customerId}/profile`).then(unwrap);
}

export function updateProfile(
  customerId: number,
  payload: Partial<{
    segment: BackendCustomerSegment | null;
    lifecycle_stage: BackendLifecycleStage | null;
    manager_id: number | null;
    company_name: string | null;
    tax_id: string | null;
  }>,
): Promise<BackendCustomerProfile> {
  return request<{ data: BackendCustomerProfile }>(`/admin/crm/customers/${customerId}/profile`, {
    method: 'PATCH',
    body: payload,
  }).then(unwrap);
}

// -----------------------------------------------------------------------------
// Customer directory & 360° overview
// -----------------------------------------------------------------------------

/**
 * The two contact identities the directory can list.
 *
 * There is no third "typed-in CRM card": a profile row is a foreign key into
 * `users`, so a contact with no account cannot exist server-side. Registering one
 * is a users-console decision (`/admin/users`), never a side effect of browsing.
 */
export type CustomerSource = 'account' | 'guest';

/** The commercial tiers the pricing engine knows; `new`/`returning` mean "no live tier". */
export type CustomerPricingGroup = 'wholesale' | 'vip';

export type CustomerListItem = {
  /** `acc:<userId>` or `guest:<normalized phone digits>` — the directory's stable key. */
  id: string;
  name: string;
  phone: string;
  email?: string;
  group?: CustomerGroup;
  source: CustomerSource;
  userId?: string;
  /** True when a `users` row backs the row, i.e. the contact block is editable. */
  linked: boolean;
  orderCount: number;
  lastOrderAt?: string;
};

/** A saved address as the overview renders it — no order-snapshot fields are invented. */
export type CustomerAddressRow = {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  region: string;
  city: string;
  address: string;
  isDefault: boolean;
};

export type CustomerProfile = CustomerListItem & {
  notes?: string;
  /** Marketing segment from the CRM classification panel — separate from `group`. */
  segment?: string | null;
  createdAt?: string;
  updatedAt?: string;
  orders: Array<{
    id: string;
    orderNumber: string;
    status: OrderStatus;
    paymentStatus: PaymentStatus;
    total: number;
    createdAt: string;
  }>;
  deliveredCount: number;
  completedPurchaseCount: number;
  netCompletedTotal: number;
  aov: number;
  /** Number of orders AOV is divided by — surfaced alongside aov in the UI. */
  aovDenominator: number;
  /** Unsettled receivables in luma; null when the identity owns no ledger row. */
  outstandingMinor: number | null;
  addresses: CustomerAddressRow[];
  returns: Array<{
    id: string;
    orderId: string;
    status: string;
    refundStatus: string | null;
    createdAt: string;
  }>;
  conversations: Array<{
    id: string;
    status: string;
    visitorName: string;
    lastMessageAt: string;
  }>;
};

type BackendDirectoryRow = {
  id: string;
  userId: string | null;
  name: string;
  phone: string;
  email: string | null;
  group: CustomerGroup | null;
  source: CustomerSource;
  linked: boolean;
  orderCount: number;
  lastOrderAt: string | null;
};

type BackendOverviewRow = BackendDirectoryRow & {
  notes: string | null;
  segment: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  orders: Array<{
    id: string;
    orderNumber: string | null;
    status: string;
    paymentStatus: string;
    total: number;
    createdAt: string | null;
  }>;
  deliveredCount: number;
  completedPurchaseCount: number;
  netCompletedTotal: number;
  aov: number;
  aovDenominator: number;
  outstandingMinor: number | null;
  addresses: Array<{
    id: string;
    label: string | null;
    recipientName: string | null;
    phone: string | null;
    region: string | null;
    city: string | null;
    addressLine: string | null;
    isDefault: boolean;
  }>;
  returns: Array<{
    id: string;
    orderId: string;
    status: string;
    refundStatus: string | null;
    createdAt: string | null;
  }>;
  conversations: Array<{
    id: string;
    status: string;
    visitorName: string | null;
    lastMessageAt: string | null;
  }>;
};

function toListItem(row: BackendDirectoryRow): CustomerListItem {
  return {
    id: row.id,
    userId: row.userId ?? undefined,
    name: row.name,
    phone: row.phone ?? '',
    email: row.email ?? undefined,
    group: row.group ?? undefined,
    source: row.source,
    linked: !!row.linked,
    orderCount: row.orderCount ?? 0,
    lastOrderAt: row.lastOrderAt ?? undefined,
  };
}

/**
 * One page of the customer directory. The server aggregates accounts and guests,
 * filters, sorts and then returns a real pagination envelope (audit F32), so the
 * console asks for a single page per view instead of walking every page.
 */
export async function listDirectory(
  params: { q?: string; group?: CustomerGroup; page?: number; pageSize?: number } = {},
): Promise<Paginated<CustomerListItem>> {
  const page = await request<{
    items?: BackendDirectoryRow[];
    total?: number;
    page?: number;
    pageSize?: number;
    totalPages?: number;
  }>('/admin/crm/directory', { query: { ...params } });
  return {
    items: (page.items ?? []).map(toListItem),
    total: page.total ?? 0,
    page: page.page ?? 1,
    pageSize: page.pageSize ?? params.pageSize ?? 25,
    totalPages: page.totalPages ?? 1,
  };
}

export function getOverview(id: string): Promise<CustomerProfile> {
  return request<{ data: BackendOverviewRow }>('/admin/crm/directory/overview', { query: { id } })
    .then((payload) => {
      const row = unwrap(payload);
      return {
        ...toListItem(row),
        notes: row.notes ?? undefined,
        segment: row.segment ?? null,
        createdAt: row.createdAt ?? undefined,
        updatedAt: row.updatedAt ?? undefined,
        orders: (row.orders ?? []).map((o) => ({
          id: o.id,
          orderNumber: o.orderNumber ?? o.id,
          status: orderStatus(o.status),
          paymentStatus: paymentStatus(o.paymentStatus),
          total: o.total ?? 0,
          createdAt: o.createdAt ?? '',
        })),
        deliveredCount: row.deliveredCount ?? 0,
        completedPurchaseCount: row.completedPurchaseCount ?? 0,
        netCompletedTotal: row.netCompletedTotal ?? 0,
        aov: row.aov ?? 0,
        aovDenominator: row.aovDenominator ?? 0,
        outstandingMinor: row.outstandingMinor ?? null,
        // The saved-address resource renders `addressLine`; the console's row shape
        // calls the same string `address`.
        addresses: (row.addresses ?? []).map((a) => ({
          id: a.id,
          label: a.label ?? '',
          recipientName: a.recipientName ?? '',
          phone: a.phone ?? '',
          region: a.region ?? '',
          city: a.city ?? '',
          address: a.addressLine ?? '',
          isDefault: !!a.isDefault,
        })),
        // Nullable timestamps collapse to '' here as they do above: the console's
        // date renderer takes a non-null ISO string and passes an unparseable value
        // through untouched, so an absent date renders as blank rather than "null".
        returns: (row.returns ?? []).map((r) => ({
          id: r.id,
          orderId: r.orderId,
          status: r.status,
          refundStatus: r.refundStatus ?? null,
          createdAt: r.createdAt ?? '',
        })),
        conversations: (row.conversations ?? []).map((c) => ({
          id: c.id,
          status: c.status,
          visitorName: c.visitorName ?? '',
          lastMessageAt: c.lastMessageAt ?? '',
        })),
      };
    });
}

/** Contact block only — the tier has its own audited pricing endpoint (§4). */
export async function saveCustomer(input: {
  id: string | number;
  name: string;
  phone: string;
  email: string;
  notes: string;
}): Promise<CustomerListItem> {
  const numeric = Number(String(input.id).replace(/^acc:/, ''));
  const payload = await request<{ data: BackendDirectoryRow }>(`/admin/crm/customers/${numeric}`, {
    method: 'PATCH',
    body: {
      name: input.name.trim(),
      phone: input.phone.trim(),
      email: input.email.trim(),
      notes: input.notes.trim(),
    },
  });
  return toListItem(unwrap(payload));
}

/**
 * Move a customer between the tiers the directory shows.
 *
 * `wholesale`/`vip` are live `customer_pricing_assignments` rows — exactly what
 * `PricingContext::forUser()` resolves at quote time — so claiming one assigns it
 * and dropping back to `new`/`returning` revokes it, letting the server re-derive
 * the history-based label. The browser never prices anything from a tier (§4).
 */
export async function assignGroup(
  userId: string,
  group: CustomerGroup,
): Promise<{ group: CustomerGroup }> {
  const live = await listCustomerPricing({ userId, live: true, pageSize: 50 });
  await Promise.all(
    live.items.map((assignment) => revokeCustomerPricing(assignment.id, 'Reclassified from the customer directory')),
  );
  if (group === 'wholesale' || group === 'vip') {
    await assignCustomerPricing(userId, { group });
  }
  return { group };
}

/**
 * The signed-in shopper's own live tier, resolved by the server.
 *
 * Read-only and identity-scoped: it labels a tier the storefront is already
 * showing, and every figure the tier produces arrives on the server-priced payload.
 */
export async function getPricingGroup(): Promise<{ group: CustomerPricingGroup | undefined }> {
  const payload = await request<{ group: string | null }>('/account/pricing-group');
  return {
    group: payload.group === 'wholesale' || payload.group === 'vip' ? payload.group : undefined,
  };
}
