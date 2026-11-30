import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/apiClient';
import type { CategoryPayload } from '../../services/types';

export function useAdminCreateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CategoryPayload) => api.adminCreateCategory(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['categories'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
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
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['categories'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
    },
  });
}

export function useAdminDeleteCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminDeleteCategory(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['categories'] });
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
      queryClient.setQueryData(['categories'], nextCategories);
      void queryClient.invalidateQueries({ queryKey: ['categories'] });
    },
  });
}
