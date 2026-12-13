import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';

/* ─── Queries ──────────────────────────────────────────────────────────── */

export function useAdminReturns(params?: { status?: string; orderId?: string }) {
  return useQuery({
    queryKey: [...queryKeys.admin.returns, params ?? {}] as const,
    queryFn: () => api.adminListReturns(params),
    // Skip fetching while a route id is still resolving, otherwise an empty
    // orderId would silently fall through to "list all returns".
    enabled: !params?.orderId || params.orderId.length > 0,
    staleTime: 10_000,
  });
}

export function useAdminReturn(id: string) {
  return useQuery({
    queryKey: queryKeys.admin.return(id),
    queryFn: () => api.adminGetReturn(id),
    enabled: !!id,
    staleTime: 10_000,
  });
}

export function useReturnEligibility(orderId: string) {
  return useQuery({
    queryKey: [...queryKeys.admin.returns, 'eligibility', orderId] as const,
    queryFn: () => api.adminGetReturnEligibility(orderId),
    enabled: !!orderId,
    staleTime: 10_000,
  });
}

/* ─── Mutations ────────────────────────────────────────────────────────── */

export function useAdminCreateReturn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: unknown) => api.adminCreateReturn(input),
    onSuccess: () => invalidateDomain(qc, 'returnChanged'),
  });
}

export function useAdminApproveReturn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: unknown) => api.adminApproveReturn(input),
    onSuccess: () => invalidateDomain(qc, 'returnChanged'),
  });
}

export function useAdminRejectReturn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: unknown) => api.adminRejectReturn(input),
    onSuccess: () => invalidateDomain(qc, 'returnChanged'),
  });
}

export function useAdminReceiveReturn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: unknown) => api.adminReceiveReturn(input),
    onSuccess: () => {
      invalidateDomain(qc, 'returnChanged');
      invalidateDomain(qc, 'stockChanged');
    },
  });
}

export function useAdminRecordRefund() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: unknown) => api.adminRecordRefund(input),
    onSuccess: () => invalidateDomain(qc, 'returnChanged'),
  });
}
