import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/apiClient';
import type { CreateReviewPayload } from '../services/types';
import { useAuthStore } from '../store/authStore';
import type { CartItem } from '../store/cartStore';
import { useWishlistStore } from '../store/wishlistStore';

export function useCartValidation(items: CartItem[], enabled = true) {
  return useQuery({
    queryKey: ['cart-validation', items],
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
    staleTime: 1000 * 15,
  });
}

export function useWishlist() {
  const user = useAuthStore((s) => s.user);
  const items = useWishlistStore((s) => s.items);
  const hydrated = useWishlistStore((s) => s.hydrated);
  const hydrate = useWishlistStore((s) => s.hydrate);
  const toggleStore = useWishlistStore((s) => s.toggle);

  useEffect(() => {
    void hydrate(user?.id ?? null);
  }, [user?.id, hydrate]);

  return {
    items,
    hydrated,
    isWishlisted: (productId: string) => items.includes(productId),
    toggle: (productId: string) => toggleStore(productId, user?.id ?? null),
  };
}

export function useProductReviews(productId: string) {
  return useQuery({
    queryKey: ['reviews', productId],
    queryFn: () => api.getProductReviews(productId),
    enabled: Boolean(productId),
  });
}

export function useCreateProductReview(productId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateReviewPayload) =>
      api.createProductReview(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['reviews', productId] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'reviews'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
    },
  });
}

export function usePromoRules() {
  return useQuery({
    queryKey: ['promo-rules'],
    queryFn: () => api.getPromoRules(),
    staleTime: 1000 * 60 * 2,
  });
}

export function useSearchSuggestions(query: string) {
  const trimmed = query.trim();
  return useQuery({
    queryKey: ['search-suggestions', trimmed],
    queryFn: () => api.getSearchSuggestions(trimmed),
    enabled: trimmed.length >= 2,
    staleTime: 1000 * 30,
  });
}
