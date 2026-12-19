import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../lib/queryKeys';
import { api } from '../services/apiClient';
import type { CreateReviewPayload } from '../services/types';
import { useAuthStore } from '../store/authStore';
import type { CartItem } from '../store/cartStore';
import { resolveWishlistOwnerKey, useWishlistStore } from '../store/wishlistStore';

export function useCartValidation(items: CartItem[], enabled = true) {
  return useQuery({
    queryKey: queryKeys.cartValidation(items),
    queryFn: () =>
      api.validateCartLines(
        items.map((i) => ({
          productId: i.productId,
          variantId: i.variantId,
          qty: i.qty,
          expectedPrice: i.expectedPrice,
        })),
      ),
    enabled: enabled && items.length > 0,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });
}

export function useWishlist() {
  const user = useAuthStore((s) => s.user);
  const sessionStatus = useAuthStore((s) => s.sessionStatus);
  const ownerKey = resolveWishlistOwnerKey(sessionStatus === 'authenticated' ? user?.id : null);
  const items = useWishlistStore((s) => s.items);
  const currentOwnerKey = useWishlistStore((s) => s.ownerKey);
  const hydrated = useWishlistStore((s) => s.hydrated);
  const hydrate = useWishlistStore((s) => s.hydrate);
  const toggleStore = useWishlistStore((s) => s.toggle);

  useEffect(() => {
    if (sessionStatus === 'pending') return;
    void hydrate(sessionStatus === 'authenticated' ? user?.id ?? null : null).catch(() => {});
  }, [user?.id, sessionStatus, hydrate]);

  return {
    items: currentOwnerKey === ownerKey ? items : [],
    hydrated: sessionStatus !== 'pending' && currentOwnerKey === ownerKey && hydrated,
    isWishlisted: (productId: string) => currentOwnerKey === ownerKey && items.includes(productId),
    toggle: (productId: string) => toggleStore(productId, user?.id ?? null),
  };
}

export function useProductReviews(productId: string) {
  return useQuery({
    queryKey: queryKeys.reviews(productId),
    queryFn: () => api.getProductReviews(productId),
    enabled: Boolean(productId),
    staleTime: 30_000,
  });
}

export function useCreateProductReview(productId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateReviewPayload) =>
      api.createProductReview(payload),
    onSuccess: () => {
      invalidateDomain(queryClient, 'reviewChanged', { entityId: productId });
    },
  });
}

export function usePromoRules() {
  return useQuery({
    queryKey: queryKeys.promoRules,
    queryFn: () => api.getPromoRules(),
    staleTime: 30_000,
  });
}

export function useSearchSuggestions(query: string) {
  const trimmed = query.trim();
  return useQuery({
    queryKey: queryKeys.searchSuggestions(trimmed),
    queryFn: () => api.getSearchSuggestions(trimmed),
    enabled: trimmed.length >= 2,
    staleTime: 15_000,
  });
}
