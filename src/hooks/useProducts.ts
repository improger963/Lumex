import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../services/apiClient';
import type { GetProductsParams } from '../services/types';

export function useProducts(params: GetProductsParams = {}) {
  return useQuery({
    queryKey: ['products', params],
    queryFn: () => api.getProducts(params),
    placeholderData: keepPreviousData,
  });
}

export function useRelatedProducts(productId: string, limit = 4) {
  return useQuery({
    queryKey: ['related-products', productId, limit],
    queryFn: () => api.getRelatedProducts(productId, limit),
    enabled: Boolean(productId),
  });
}
