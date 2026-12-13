import { useMutation, useQueryClient } from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import type { CategoryPayload } from '../../services/types';

export function useAdminCreateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CategoryPayload) => api.adminCreateCategory(payload),
    onSuccess: () => {
      invalidateDomain(queryClient, 'categoryChanged');
    },
  });
}

export function useAdminUpdateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: Partial<CategoryPayload>;
    }) => api.adminUpdateCategory(id, payload),
    onSuccess: (_res, vars) => {
      invalidateDomain(queryClient, 'categoryChanged', { entityId: vars.id });
    },
  });
}

export function useAdminDeleteCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminDeleteCategory(id),
    onSuccess: (_res, id) => {
      invalidateDomain(queryClient, 'categoryChanged', { entityId: id });
    },
  });
}

export function useAdminReorderCategories() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      parentId,
      orderedIds,
    }: {
      parentId: string | null;
      orderedIds: string[];
    }) => api.adminReorderCategories(parentId, orderedIds),
    onSuccess: (nextCategories) => {
      queryClient.setQueryData(queryKeys.categories, nextCategories);
      invalidateDomain(queryClient, 'categoryChanged');
    },
  });
}
