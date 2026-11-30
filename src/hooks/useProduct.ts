import { useQuery } from '@tanstack/react-query';
import { api } from '../services/apiClient';

export function useProduct(slug: string) {
  return useQuery({
    queryKey: ['product', slug],
    queryFn: () => api.getProduct(slug),
    enabled: Boolean(slug),
  });
}

export function useRelatedProducts(productId: string, limit = 4) {
  return useQuery({
    queryKey: ['related-products', productId, limit],
    queryFn: () => api.getRelatedProducts(productId, limit),
    enabled: Boolean(productId),
  });
}
