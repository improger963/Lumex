import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { api } from '../services/apiClient';
import type { BackendPriceCard } from '../services/http/pricing';

/**
 * Batched authoritative price cards for a visible set (spec §28 / §38).
 *
 * A storefront grid used to open one `/pricing/price` request per card. That
 * multiplied into the shared `quote` rate bucket (30/min), and every throttled
 * card failed and was then rendered at its BASE price — an active campaign
 * visibly disappeared from the shelf without an error. This provider resolves
 * the whole visible set in one `/pricing/price-cards` request backed by a single
 * `PricingEngine::priceCatalog()` pass, so the request count drops while the
 * limit, the engine and the per-sellable cache keys stay exactly as they were.
 *
 * Cards live under the `['price-card']` prefix, so the existing `pricingChanged`
 * bust (Reverb or a local write) invalidates batched and single reads alike.
 * Nothing here computes a price: a missing entry means no card, never a fallback
 * number (§03/§06).
 */

/** Tokens per request: keeps a large grid well inside URL/header bounds. */
const CHUNK = 40;

export type PriceCardBatchState = {
  /** Resolved cards by `"type:id"`; `undefined` while the batch is in flight. */
  cards: Map<string, BackendPriceCard | null> | undefined;
  isLoading: boolean;
  isError: boolean;
};

const PriceCardBatchContext = createContext<PriceCardBatchState | null>(null);

/** The active batch scope, or `null` outside a provider (single-card reads). */
export function usePriceCardBatch(): PriceCardBatchState | null {
  return useContext(PriceCardBatchContext);
}

export function PriceCardBatchProvider({
  items,
  children,
}: {
  /** Sellable tokens, e.g. `['product:12', 'product:31']`. */
  items: readonly string[];
  children: ReactNode;
}) {
  const tokens = useMemo(() => {
    const seen = new Set<string>();
    for (const token of items) {
      if (token) seen.add(token);
    }
    return [...seen];
  }, [items]);

  const idsKey = tokens.join(',');

  const query = useQuery({
    queryKey: queryKeys.priceCardBundle(idsKey),
    queryFn: async () => {
      const chunks: string[][] = [];
      for (let i = 0; i < tokens.length; i += CHUNK) {
        chunks.push(tokens.slice(i, i + CHUNK));
      }
      const parts = await Promise.all(chunks.map((chunk) => api.pricingApi.getPriceCards(chunk)));
      const merged: Record<string, BackendPriceCard | null> = Object.assign({}, ...parts);
      // Every requested token gets an entry (null = no valid price), so a card
      // inside this scope never falls back to a per-card request.
      return new Map(tokens.map((token) => [token, merged[token] ?? null]));
    },
    enabled: tokens.length > 0,
    staleTime: 30_000,
    // A failed authoritative read must surface, never silently become a demo price.
    retry: 0,
  });

  const value = useMemo<PriceCardBatchState>(
    () => ({
      cards: tokens.length === 0 ? new Map() : query.data,
      isLoading: tokens.length > 0 && query.isLoading,
      isError: query.isError,
    }),
    [tokens.length, query.data, query.isLoading, query.isError],
  );

  return (
    <PriceCardBatchContext.Provider value={value}>
      {children}
    </PriceCardBatchContext.Provider>
  );
}
