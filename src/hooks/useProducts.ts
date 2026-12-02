import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../services/apiClient';
import type { GetProductsParams } from '../services/types';

export function useProducts(params: GetProductsParams = {}, enabled = true) {
  return useQuery({
    queryKey: ['products', params],
    queryFn: () => api.getProducts(params),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useProductsByIds(ids: string[], activeOnly = false) {
  const normalizedIds = useMemo(
    () => Array.from(new Set(ids.filter(Boolean))).sort(),
    [ids],
  );

  return useQuery({
    queryKey: ['products', 'byIds', normalizedIds, activeOnly],
    queryFn: () => api.getProductsByIds(normalizedIds, activeOnly),
    enabled: normalizedIds.length > 0,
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
