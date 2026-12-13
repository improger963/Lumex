import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import type {
  DatabaseBackupPayload,
  ProductReviewStatus,
  PromoRulePayload,
} from '../../services/types';

// ---------------- PROMO RULES ----------------

export function usePromoRules() {
  return useQuery({
    queryKey: queryKeys.admin.promoRules,
    queryFn: () => api.getPromoRules(),
  });
}

export function useAdminCreatePromoRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: PromoRulePayload) => api.adminCreatePromoRule(payload),
    onSuccess: () => {
      invalidateDomain(queryClient, 'promoRuleChanged');
    },
  });
}

export function useAdminUpdatePromoRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: Partial<PromoRulePayload>;
    }) => api.adminUpdatePromoRule(id, payload),
    onSuccess: (_res, vars) => {
      invalidateDomain(queryClient, 'promoRuleChanged', { entityId: vars.id });
    },
  });
}

export function useAdminDeletePromoRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminDeletePromoRule(id),
    onSuccess: (_res, id) => {
      invalidateDomain(queryClient, 'promoRuleChanged', { entityId: id });
    },
  });
}

// ---------------- MODERATION ----------------

export function useAdminReviews() {
  return useQuery({
    queryKey: queryKeys.admin.reviews,
    queryFn: () => api.adminGetReviews(),
  });
}

export function useAdminModerateReview() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      status,
    }: {
      id: string;
      status: ProductReviewStatus;
    }) => api.adminModerateReview(id, status),
    onSuccess: (_res, vars) => {
      invalidateDomain(queryClient, 'reviewChanged', { entityId: vars.id });
    },
  });
}

export function useAdminCallbacks() {
  return useQuery({
    queryKey: queryKeys.admin.callbacks,
    queryFn: () => api.adminGetCallbacks(),
  });
}

export function useAdminHandleCallback() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminHandleCallback(id),
    onSuccess: (_res, id) => {
      invalidateDomain(queryClient, 'moderationChanged', { entityId: id });
    },
  });
}

export function useAdminBackInStock() {
  return useQuery({
    queryKey: queryKeys.admin.backInStock,
    queryFn: () => api.adminGetBackInStock(),
  });
}

export function useAdminMarkBackInStockNotified() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminMarkBackInStockNotified(id),
    onSuccess: (_res, id) => {
      invalidateDomain(queryClient, 'moderationChanged', { entityId: id });
    },
  });
}

export function useAdminNewsletterSubscribers() {
  return useQuery({
    queryKey: queryKeys.admin.newsletter,
    queryFn: () => api.adminGetNewsletterSubscribers(),
  });
}

// ---------------- GLOBAL SEARCH ----------------

export function useAdminGlobalSearch(query: string) {
  const trimmed = query.trim();
  return useQuery({
    queryKey: queryKeys.admin.globalSearch(trimmed),
    queryFn: () => api.adminGlobalSearch(trimmed),
    enabled: trimmed.length >= 2,
    staleTime: 10_000,
  });
}

// ---------------- AUDIT LOGS & BACKUP ----------------

export function useAdminAuditLogs(params: {
  entityType?: string;
  search?: string;
  page?: number;
  pageSize?: number;
} = {}) {
  return useQuery({
    queryKey: queryKeys.admin.auditLogsList(params),
    queryFn: () => api.adminGetAuditLogs(params),
    placeholderData: keepPreviousData,
  });
}

export function useAdminExportDatabase() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.adminExportDatabase(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.admin.auditLogs });
    },
  });
}

export function useAdminImportDatabase() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: DatabaseBackupPayload) =>
      api.adminImportDatabase(payload),
    onSuccess: () => {
      invalidateDomain(queryClient, 'backupRestored');
    },
  });
}
