import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import type { CustomerGroup } from '../../services/types';

/* ─── Queries ──────────────────────────────────────────────────────────── */

export function useAdminCustomers(params?: {
  q?: string;
  /** Phase 04 §4 — `regular` filters the no-live-tier identities. */
  group?: CustomerGroup | 'regular';
  page?: number;
  pageSize?: number;
}) {
  return useQuery({
    queryKey: [...queryKeys.admin.customers, params ?? {}] as const,
    queryFn: () => api.adminListCustomers(params),
    staleTime: 15_000,
  });
}

export function useAdminCustomer(id: string) {
  return useQuery({
    queryKey: queryKeys.admin.customer(id),
    queryFn: () => api.adminGetCustomer(id),
    enabled: !!id,
    staleTime: 10_000,
  });
}

/* ─── Mutations ────────────────────────────────────────────────────────── */

export function useAdminSaveCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<typeof api.adminSaveCustomer>[0]) => api.adminSaveCustomer(input),
    onSuccess: () => invalidateDomain(qc, 'customerChanged'),
  });
}

export function useAdminAssignCustomerGroup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, group }: { userId: string; group: CustomerGroup }) =>
      api.adminAssignCustomerGroup(userId, group),
    onSuccess: () => invalidateDomain(qc, 'customerChanged'),
  });
}
