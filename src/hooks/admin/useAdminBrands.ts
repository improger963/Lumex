import { useMutation, useQueryClient } from '@tanstack/react-query';
import { invalidateDomain } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import type { BrandPayload } from '../../services/types';

export function useAdminCreateBrand() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: BrandPayload) => api.adminCreateBrand(payload),
    onSuccess: () => {
      invalidateDomain(queryClient, 'brandChanged');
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
    onSuccess: (_res, vars) => {
      invalidateDomain(queryClient, 'brandChanged', { entityId: vars.id });
    },
  });
}

export function useAdminDeleteBrand() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminDeleteBrand(id),
    onSuccess: (_res, id) => {
      invalidateDomain(queryClient, 'brandChanged', { entityId: id });
    },
  });
}
