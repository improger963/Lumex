import type { Paginated, Query } from './inventory';
import { request } from './client';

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
