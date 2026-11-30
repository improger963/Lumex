import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/apiClient';
import type { BrandPayload } from '../../services/types';

export function useAdminCreateBrand() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: BrandPayload) => api.adminCreateBrand(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['brands'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
    },
  });
}

export function useAdminUpdateBrand() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: Partial<BrandPayload>;
    }) => api.adminUpdateBrand(id, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['brands'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
    },
  });
}

export function useAdminDeleteBrand() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminDeleteBrand(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['brands'] });
    },
  });
}
