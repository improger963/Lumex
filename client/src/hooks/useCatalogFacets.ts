import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { api } from '../services/apiClient';
import type { CatalogFacetScope, CatalogFacets } from '../services/types';

/**
 * Server-aggregated facet snapshot (audit F32). Replaces the old full-catalog
 * page walk the sidebar used to count with: one aggregate call, cached like
 * the other slow-moving storefront snapshots. Server domain events still
 * invalidate it the moment a product, stock, price, category or brand changes.
 *
 * `scope` must be referentially stable (memoize it) — it is part of the query
 * key, and identical scopes dedupe to a single request.
 */
export function useCatalogFacets(scope: CatalogFacetScope = {}, staleTime = 5 * 60_000) {
  return useQuery<CatalogFacets>({
    queryKey: queryKeys.catalogFacetsList(scope),
    queryFn: () => api.getCatalogFacets(scope),
    staleTime,
  });
}