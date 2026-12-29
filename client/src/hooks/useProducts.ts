import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { api } from '../services/apiClient';
import type { DailyOfferContent, GetProductsParams } from '../services/types';
import { AUTO_OFFER_PARAMS } from '../lib/offerSource';

export function useProducts(params: GetProductsParams = {}, enabled = true, staleTime = 30_000) {
  return useQuery({
    queryKey: queryKeys.products.list(params),
    queryFn: () => api.getProducts(params),
    enabled,
    staleTime,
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

export function useSellables(items: string[]) {
  const normalizedItems = useMemo(
    () => Array.from(new Set(items.filter(Boolean))).sort(),
    [items],
  );

  return useQuery({
    queryKey: queryKeys.products.sellables(normalizedItems),
    queryFn: () => api.getSellables(normalizedItems),
    enabled: normalizedItems.length > 0,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
}

/** Shared storefront/editor selection; unpublished products never enter the offer. */
export function useDailyOfferProduct(offer: DailyOfferContent | null) {
  const enabled = Boolean(offer?.enabled && offer.mode !== 'hidden');
  const ids = useMemo(() => enabled
    ? [offer?.mode === 'manual' ? offer.productId : undefined, offer?.fallbackProductId]
      .filter((id): id is string => Boolean(id))
    : [], [enabled, offer?.mode, offer?.productId, offer?.fallbackProductId]);
  const selected = useProductsByIds(ids, true);
  const selectedProducts = selected.isPlaceholderData ? [] : selected.data ?? [];
  const manual = offer?.mode === 'manual'
    ? selectedProducts.find((product) => product.id === offer.productId)
    : undefined;
  const fallback = selectedProducts.find((product) => product.id === offer?.fallbackProductId);
  const waitingForSelection = ids.length > 0 && (selected.isLoading || selected.isPlaceholderData);
  const automaticEnabled = enabled && (offer?.mode === 'auto' || (!waitingForSelection && !manual && !fallback));
  const automatic = useProducts(AUTO_OFFER_PARAMS, automaticEnabled);
  const automaticProduct = automaticEnabled ? automatic.data?.items[0] : undefined;
  const product = enabled
    ? (offer?.mode === 'manual' ? manual ?? fallback ?? automaticProduct : automaticProduct ?? fallback) ?? null
    : null;
  const usingFallback = Boolean(product && (offer?.mode === 'manual' ? product.id !== offer.productId : !automaticProduct));
  return {
    product,
    loading: enabled && (waitingForSelection || (automaticEnabled && automatic.isLoading)),
    // Dedicated artwork belongs to its selected product, never to its replacement.
    displayOffer: offer && usingFallback ? { ...offer, imageMediaId: undefined, imageUrl: undefined } : offer,
  };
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
 * Order-derived best sellers. The feed reports `basis: 'none'` when no sale has
 * happened yet, so a rail can drop itself instead of inventing popularity.
 */
export function useBestSellers(limit = 8, enabled = true) {
  return useQuery({
    queryKey: queryKeys.bestSellers(limit),
    queryFn: () => api.getBestSellerProducts(limit),
    enabled,
    staleTime: 60_000,
  });
}
