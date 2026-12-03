import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { api } from '../services/apiClient';
import type { GetProductsParams } from '../services/types';

export function useProducts(params: GetProductsParams = {}, enabled = true) {
  return useQuery({
    queryKey: queryKeys.products.list(params),
    queryFn: () => api.getProducts(params),
    enabled,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
}

export function useProductsByIds(ids: string[], activeOnly = false) {
  const normalizedIds = useMemo(
    () => Array.from(new Set(ids.filter(Boolean))).sort(),
    [ids],
  );

  return useQuery({
    queryKey: queryKeys.products.byIds(normalizedIds, activeOnly),
    queryFn: () => api.getProductsByIds(normalizedIds, activeOnly),
    enabled: normalizedIds.length > 0,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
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
