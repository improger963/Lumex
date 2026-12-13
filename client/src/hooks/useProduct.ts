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

/**
 * Genuine co-purchases for a product, with a labelled related fallback when the
 * order history has nothing to say. Consumers must read `basis` before using a
 * "frequently bought" heading.
 */
export function useFrequentlyBoughtTogether(productId: string, limit = 3) {
  return useQuery({
    queryKey: queryKeys.frequentlyBoughtTogether(productId, limit),
    queryFn: () => api.getFrequentlyBoughtTogether(productId, limit),
    enabled: Boolean(productId),
    staleTime: 30_000,
  });
}
