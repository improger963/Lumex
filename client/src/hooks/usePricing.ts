import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { api } from '../services/apiClient';
import type { BackendDailyOffer, BackendPriceCard } from '../services/http/pricing';
import type { DiscountStatus } from '../services/types';

/**
 * Storefront integration for the Backend V5 commercial engine (spec §38).
 *
 * These hooks are the ONLY place a public price is allowed to come from the
 * network. They are dormant in demo mode — {@link api.pricingApi.isBackend}
 * disables the query and the value is `null`, so every card/PDP keeps using the
 * isolated `lib/pricing.ts` demo path unchanged. In backend mode the query reads
 * the server's authoritative card, which the caller overlays on the demo figure:
 * the browser never recomputes or overrides an authoritative price (§03/§36).
 *
 * Results are cached per sellable + qty under {@link queryKeys.priceCard} and
 * bust automatically on the `pricingChanged` / `priceChanged` domain events.
 */

/** The live server price card for one sellable, or `null` (demo / unresolved). */
export function useAuthoritativePriceCard(
  type: 'product' | 'variant',
  id: string | number | undefined | null,
  qty?: number | string,
) {
  return useQuery<BackendPriceCard | null>({
    queryKey: queryKeys.priceCard(type, id == null ? undefined : String(id), qty),
    queryFn: () => api.pricingApi.getPriceCard(type, id as string | number, qty),
    enabled: api.pricingApi.isBackend() && id != null,
    staleTime: 30_000,
    // A failed authoritative read must surface, never silently become a demo price.
    retry: 0,
  });
}

/** The single live storefront daily offer, or `null` (demo / none configured). */
export function useAuthoritativeDailyOffer() {
  return useQuery<BackendDailyOffer | null>({
    queryKey: queryKeys.dailyOffer,
    queryFn: () => api.pricingApi.getDailyOffer(),
    enabled: api.pricingApi.isBackend(),
    staleTime: 60_000,
    retry: 0,
  });
}

/**
 * Overlay an authoritative server card onto a demo-resolved price so the existing
 * ProductCard / PDP markup renders unchanged. When there is no card (demo mode,
 * guest without a configured price, or a not-yet-loaded query) the demo value is
 * returned untouched — the caller decides whether to show a loading state.
 */
export interface DisplayPrice {
  price: number;
  basePrice: number;
  discountPercent: number;
  discountStatus: DiscountStatus | null;
  promotionId: string | null;
  priceListCode: string | null;
  /** True when the numbers came from the authoritative backend, not demo logic. */
  authoritative: boolean;
}

export function overlayAuthoritativePrice(
  demo: { price: number; basePrice: number; discountPercent: number; discountStatus: DiscountStatus | null },
  card: BackendPriceCard | null | undefined,
): DisplayPrice {
  if (!card) {
    return { ...demo, promotionId: null, priceListCode: null, authoritative: false };
  }
  // Never trust a not-purchasable card (no valid price) — keep the server's own
  // effective figure and reflect its real discount state (§06 "no price").
  const status = card.status === 'active' || card.status === 'scheduled' ? card.status : null;
  return {
    price: card.effectivePrice,
    basePrice: card.basePrice,
    discountPercent: card.discountPercent,
    discountStatus: status,
    promotionId: card.promotionId,
    priceListCode: card.priceListCode,
    authoritative: true,
  };
}
