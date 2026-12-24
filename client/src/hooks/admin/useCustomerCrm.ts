import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import type {
  BackendCrmCustomerOption,
  BackendCustomerNote,
  Paginated,
  Query,
} from '../../services/http/crm';

/**
 * CRM hooks — the simplified customer surface (directory picker, notes).
 *
 * Backend-only: the IndexedDB demo keeps its own lightweight customer note and
 * never pretends to have a follow-up queue. Mutations bust `crmChanged`, which
 * refreshes the customer list, the customer record and the customer stats.
 *
 * Phase 04 §2 — tag, follow-up and classification hooks retired with the
 * advanced CRM.
 */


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
    enabled: customerId !== null,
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