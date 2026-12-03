import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { api } from '../../services/apiClient';
import type {
  DatabaseBackupPayload,
  ProductReviewStatus,
  PromoRulePayload,
} from '../../services/types';

// ---------------- PROMO RULES ----------------

export function usePromoRules() {
  return useQuery({
    queryKey: ['admin', 'promo-rules'],
    queryFn: () => api.getPromoRules(),
  });
}

export function useAdminCreatePromoRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: PromoRulePayload) => api.adminCreatePromoRule(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'promo-rules'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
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
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'promo-rules'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}

export function useAdminDeletePromoRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminDeletePromoRule(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'promo-rules'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}

// ---------------- MODERATION ----------------

export function useAdminReviews() {
  return useQuery({
    queryKey: ['admin', 'reviews'],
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
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'reviews'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      void queryClient.invalidateQueries({ queryKey: ['product-reviews'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['product'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}

export function useAdminCallbacks() {
  return useQuery({
    queryKey: ['admin', 'callbacks'],
    queryFn: () => api.adminGetCallbacks(),
  });
}

export function useAdminHandleCallback() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminHandleCallback(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'callbacks'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}

export function useAdminBackInStock() {
  return useQuery({
    queryKey: ['admin', 'back-in-stock'],
    queryFn: () => api.adminGetBackInStock(),
  });
}

export function useAdminMarkBackInStockNotified() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminMarkBackInStockNotified(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'back-in-stock'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}

export function useAdminNewsletterSubscribers() {
  return useQuery({
    queryKey: ['admin', 'newsletter'],
    queryFn: () => api.adminGetNewsletterSubscribers(),
  });
}

// ---------------- AUDIT LOGS & BACKUP ----------------

export function useAdminAuditLogs(params: {
  entityType?: string;
  page?: number;
  pageSize?: number;
} = {}) {
  return useQuery({
    queryKey: ['admin', 'audit-logs', params],
    queryFn: () => api.adminGetAuditLogs(params),
    placeholderData: keepPreviousData,
  });
}

export function useAdminExportDatabase() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.adminExportDatabase(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}

export function useAdminImportDatabase() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: DatabaseBackupPayload) =>
      api.adminImportDatabase(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries();
    },
  });
}
