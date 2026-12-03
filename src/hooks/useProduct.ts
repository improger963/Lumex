import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { api } from '../services/apiClient';

export function useProduct(slug: string, preview = false) {
  return useQuery({
    queryKey: queryKeys.product(slug, preview),
    queryFn: () => api.getProduct(slug, { allowInactivePreview: preview }),
    enabled: Boolean(slug),
    staleTime: 15_000,
    retry: false,
  });
}

export function useRelatedProducts(productId: string, limit = 4) {
  return useQuery({
    queryKey: queryKeys.relatedProducts(productId, limit),
    queryFn: () => api.getRelatedProducts(productId, limit),
    enabled: Boolean(productId),
    staleTime: 30_000,
  });
}
