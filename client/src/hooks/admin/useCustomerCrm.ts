import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import type {
  BackendCrmCustomerOption,
  BackendCustomerFollowup,
  BackendCustomerNote,
  BackendCustomerProfile,
  BackendCustomerTag,
  Paginated,
  Query,
} from '../../services/http/crm';

/**
 * V8.3.3 §5 — CRM hooks (§3 surface: notes, tags, follow-ups, classification).
 *
 * Backend-only: the IndexedDB demo keeps its own lightweight customer note and
 * never pretends to have a follow-up queue. Mutations bust `crmChanged`, which
 * refreshes the customer list, the customer record and the §4 customer stats.
 */

const isBackend = () => api.crmApi.isBackend();

function useCrmMutation<TVars, TRes>(fn: (vars: TVars) => Promise<TRes>) {
  const queryClient = useQueryClient();
  return useMutation<TRes, unknown, TVars>({
    mutationFn: fn,
    onSuccess: () => invalidateDomain(queryClient, 'crmChanged'),
  });
}

// -----------------------------------------------------------------------------
// Customer directory (picker source)
// -----------------------------------------------------------------------------

/** The lookup must not fire a request per keystroke. */
function useDebouncedTerm(term: string, delayMs = 350): string {
  const [settled, setSettled] = useState(term);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(term), delayMs);
    return () => window.clearTimeout(timer);
  }, [term, delayMs]);
  return settled;
}

export function useCrmCustomerLookup(term: string) {
  const debounced = useDebouncedTerm(term);
  return useQuery<{ items: BackendCrmCustomerOption[] }>({
    queryKey: queryKeys.admin.crmSurface.customers(debounced.trim()),
    queryFn: () => api.crmApi.listCustomers({ q: debounced.trim() || undefined }),
    enabled: isBackend(),
    staleTime: 30_000,
  });
}

// -----------------------------------------------------------------------------
// Notes
// -----------------------------------------------------------------------------

export function useCustomerNotes(customerId: number | null, params: Query = {}) {
  return useQuery<Paginated<BackendCustomerNote>>({
    queryKey: queryKeys.admin.crmSurface.notes(customerId ?? undefined, params),
    queryFn: () => api.crmApi.listNotes(customerId as number, params),
    enabled: isBackend() && customerId !== null,
    staleTime: 20_000,
  });
}

export function useCreateCustomerNote(customerId: number | null) {
  return useCrmMutation<Parameters<typeof api.crmApi.createNote>[1], BackendCustomerNote>((payload) => {
    if (customerId === null) return Promise.reject(new Error('customer required'));
    return api.crmApi.createNote(customerId, payload);
  });
}

export function useTogglePinCustomerNote(customerId: number | null) {
  return useCrmMutation<number, BackendCustomerNote>((noteId) => {
    if (customerId === null) return Promise.reject(new Error('customer required'));
    return api.crmApi.pinNote(customerId, noteId);
  });
}

export function useDeleteCustomerNote(customerId: number | null) {
  return useCrmMutation<number, void>((noteId) => {
    if (customerId === null) return Promise.reject(new Error('customer required'));
    return api.crmApi.deleteNote(customerId, noteId);
  });
}

// -----------------------------------------------------------------------------
// Tags
// -----------------------------------------------------------------------------

/** Whole tag chart (system + custom), used by the assign picker. */
export function useCustomerTagChart() {
  return useQuery<{ items: BackendCustomerTag[]; total: number }>({
    queryKey: queryKeys.admin.crmSurface.tags,
    queryFn: () => api.crmApi.listTags(),
    enabled: isBackend(),
    staleTime: 5 * 60_000,
  });
}

/** The tags currently attached to one customer. */
export function useAssignedCustomerTags(customerId: number | null) {
  return useQuery<{ items: BackendCustomerTag[]; total: number }>({
    queryKey: queryKeys.admin.crmSurface.customerTags(customerId ?? undefined),
    queryFn: () => api.crmApi.listCustomerTags(customerId as number),
    enabled: isBackend() && customerId !== null,
    staleTime: 30_000,
  });
}

export function useCreateCustomerTag() {
  return useCrmMutation<Parameters<typeof api.crmApi.createTag>[0], BackendCustomerTag>((payload) =>
    api.crmApi.createTag(payload),
  );
}

export function useAssignCustomerTag(customerId: number | null) {
  return useCrmMutation<number, BackendCustomerTag>((tagId) => {
    if (customerId === null) return Promise.reject(new Error('customer required'));
    return api.crmApi.assignTag(customerId, tagId);
  });
}

export function useDetachCustomerTag(customerId: number | null) {
  return useCrmMutation<number, void>((tagId) => {
    if (customerId === null) return Promise.reject(new Error('customer required'));
    return api.crmApi.detachTag(customerId, tagId);
  });
}

// -----------------------------------------------------------------------------
// Follow-ups
// -----------------------------------------------------------------------------

export function useFollowups(params: Query & { customer_id?: number; status?: string; overdue?: 0 | 1 } = {}) {
  return useQuery<Paginated<BackendCustomerFollowup>>({
    queryKey: queryKeys.admin.crmSurface.followups(params),
    queryFn: () => api.crmApi.listFollowups(params),
    enabled: isBackend(),
    staleTime: 20_000,
  });
}

export function useCreateFollowup() {
  return useCrmMutation<Parameters<typeof api.crmApi.createFollowup>[0], BackendCustomerFollowup>((payload) =>
    api.crmApi.createFollowup(payload),
  );
}

export function useUpdateFollowup() {
  return useCrmMutation<
    { id: number; payload: Parameters<typeof api.crmApi.updateFollowup>[1] },
    BackendCustomerFollowup
  >(({ id, payload }) => api.crmApi.updateFollowup(id, payload));
}

export function useDeleteFollowup() {
  return useCrmMutation<number, void>((id) => api.crmApi.deleteFollowup(id));
}

// -----------------------------------------------------------------------------
// Classification
// -----------------------------------------------------------------------------

export function useCustomerProfile(customerId: number | null) {
  return useQuery<BackendCustomerProfile>({
    queryKey: queryKeys.admin.crmSurface.profile(customerId ?? undefined),
    queryFn: () => api.crmApi.getProfile(customerId as number),
    enabled: isBackend() && customerId !== null,
    staleTime: 30_000,
  });
}

export function useUpdateCustomerProfile(customerId: number | null) {
  return useCrmMutation<Parameters<typeof api.crmApi.updateProfile>[1], BackendCustomerProfile>((payload) => {
    if (customerId === null) return Promise.reject(new Error('customer required'));
    return api.crmApi.updateProfile(customerId, payload);
  });
}
