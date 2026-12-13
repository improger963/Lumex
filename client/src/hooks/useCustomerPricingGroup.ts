import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import type { WholesaleTierInput } from '../lib/pricing';
import { api } from '../services/apiClient';
import { useAuthStore } from '../store/authStore';
import { useStoreSettings } from './useStoreSettings';

/**
 * Run C: resolve the current session's wholesale pricing tier.
 *
 * Guests get `undefined` synchronously (the query is disabled, so no network
 * call). Logged-in shoppers get the tier only when a manager has linked their
 * account to a CustomerRecord tagged `wholesale` or `vip`. The result is cached
 * per user id and refreshed automatically on `customerChanged` / `settingsChanged`
 * domain events (see queryKeys invalidation map).
 */
export function useCustomerPricingGroup() {
  const userId = useAuthStore((s) => s.user?.id);
  return useQuery({
    queryKey: queryKeys.customerPricingGroup(userId ?? null),
    queryFn: () => api.getCustomerPricingGroup(),
    enabled: Boolean(userId),
    staleTime: 60_000,
  });
}

/**
 * Convenience wrapper returning the pricing-engine `tier` argument for the
 * current session: the resolved group combined with the two store-settings
 * percentages. Returns `undefined` for guests and untagged shoppers so callers
 * pass nothing and base catalog pricing applies. Combines the cached settings
 * query with the per-user tier query, so it adds no extra network round-trips.
 */
export function useWholesaleTier(): WholesaleTierInput | undefined {
  const { data } = useCustomerPricingGroup();
  const { data: settings } = useStoreSettings();
  const group = data?.group;
  if (!group) return undefined;
  return {
    group,
    wholesalePercent: settings?.wholesaleDiscountPercent,
    vipPercent: settings?.vipDiscountPercent,
    volumeTiers: settings?.volumeTiers,
  };
}
