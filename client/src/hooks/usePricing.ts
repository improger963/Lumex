import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { api } from '../services/apiClient';
import type { BackendDailyOffer, BackendPriceCard } from '../services/http/pricing';
import type { DiscountStatus } from '../services/types';
import { usePriceCardBatch } from './usePriceCardBatch';

/**
 * Storefront integration for the Backend V5 commercial engine (spec §38).
 *
 * These hooks are the ONLY place a public price is allowed to come from the
 * network. The query reads the server's authoritative card, which the caller
 * overlays on the locally resolved figure: the browser never recomputes or
 * overrides an authoritative price (§03/§36).
 *
 * Results are cached per sellable + qty under {@link queryKeys.priceCard} and
 * bust automatically on the `pricingChanged` / `priceChanged` domain events.
 *
 * Inside a {@link PriceCardBatchProvider} scope the card is read from the
 * batched `/pricing/price-cards` result instead of opening its own request: the
 * values are produced by the same engine pass and the same cache keys, so a grid
 * cannot exhaust the quote bucket and a throttled card can no longer degrade to
 * a base price.
 */

/** The live server price card for one sellable, or `null` (unresolved). */
export function useAuthoritativePriceCard(
  type: 'product' | 'variant',
  id: string | number | undefined | null,
  qty?: number | string,
) {
  const batch = usePriceCardBatch();
  // The batch endpoint prices one quantity for the whole set, so a quantity-specific
  // (volume-tier) read stays on its own key rather than a shared card.
  const batched = batch !== null && qty === undefined;
  const token = `${type}:${id ?? ''}`;

  const single = useQuery<BackendPriceCard | null>({
    queryKey: queryKeys.priceCard(type, id == null ? undefined : String(id), qty),
    queryFn: () => api.pricingApi.getPriceCard(type, id as string | number, qty),
    enabled: id != null && !batched,
    staleTime: 30_000,
    // A failed authoritative read must surface, never silently become a demo price.
    retry: 0,
  });

  if (!batched) {
    return single;
  }

  return {
    data: batch.cards?.get(token),
    isLoading: batch.isLoading,
    isError: batch.isError,
  };
}

/**
 * Batched authoritative cards for quantity-aware surfaces such as cart and
 * checkout. Lines are grouped by quantity, so volume tiers stay exact without
 * opening one request per cart row.
 */
export type AuthoritativePriceCardItem = {
  type: 'product' | 'variant';
  id: string | number;
  qty?: number | string;
};

export function useAuthoritativePriceCards(
  items: readonly AuthoritativePriceCardItem[],
  enabled = true,
) {
  const normalized = useMemo(() => {
    const unique = new Map<string, AuthoritativePriceCardItem & { token: string }>();
    for (const item of items) {
      if (item.id == null || item.id === '') continue;
      const token = `${item.type}:${item.id}`;
      unique.set(`${token}:${item.qty ?? 1}`, { ...item, token });
    }
    return [...unique.values()].sort((a, b) =>
      `${a.token}:${a.qty ?? 1}`.localeCompare(`${b.token}:${b.qty ?? 1}`),
    );
  }, [items]);

  const requestKey = normalized
    .map((item) => `${item.token}:${item.qty ?? 1}`)
    .join('|');

  return useQuery<Map<string, BackendPriceCard | null>>({
    queryKey: queryKeys.priceCardBundle(`qty:${requestKey}`),
    queryFn: async () => {
      const groups = new Map<string, typeof normalized>();
      for (const item of normalized) {
        const qtyKey = String(item.qty ?? 1);
        const group = groups.get(qtyKey) ?? [];
        group.push(item);
        groups.set(qtyKey, group);
      }

      const cards = new Map<string, BackendPriceCard | null>();
      await Promise.all([...groups.entries()].map(async ([qty, group]) => {
        for (let i = 0; i < group.length; i += 40) {
          const chunk = group.slice(i, i + 40);
          const prices = await api.pricingApi.getPriceCards(
            chunk.map((item) => item.token),
            qty,
          );
          for (const item of chunk) {
            cards.set(item.token, prices[item.token] ?? null);
          }
        }
      }));
      return cards;
    },
    enabled: enabled && normalized.length > 0,
    staleTime: 30_000,
    retry: 0,
  });
}

/** The single live storefront daily offer, or `null` (none configured). */
export function useAuthoritativeDailyOffer() {
  return useQuery<BackendDailyOffer | null>({
    queryKey: queryKeys.dailyOffer,
    queryFn: () => api.pricingApi.getDailyOffer(),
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
