import { useQuery } from '@tanstack/react-query';
import {
  buildActionCenter,
  summarizeActionCenter,
  type ActionCenterSummary,
  type ActionItem,
} from '../../lib/actionCenter';
import { canViewCostPrice } from '../../lib/permissions';
import { isPromoRuleExpiringSoon } from '../../lib/pricing';
import { queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import { useAuthStore } from '../../store/authStore';
import { useStoreSettings } from '../useStoreSettings';
import { useAdminOrders } from './useAdminOrders';
import { useAdminProducts } from './useAdminProducts';
import { useAdminStats } from './useAdminStats';
import { useRmas } from './useCommerceOps';
import { usePromoRules } from './useAdminExtensions';

const PROBE = { page: 1, pageSize: 1 } as const;

/**
 * Authoritative inputs for the Action Center.
 *
 * Every count comes from a real query with the same filter the destination page
 * applies, so the number a staff member clicks is the number they land on. The
 * list endpoints are queried with `pageSize: 1` and read `total`; the queues that
 * the stats aggregate already counts (reviews, callbacks, outbox, chats, low
 * stock) are read from there instead of running a second identical query.
 *
 * Cost/margin warnings are gated behind `canViewCostPrice` at the query level,
 * not just in the view — a manager never asks the API for the data they cannot
 * see. `enabled` keeps the hook order stable while doing so.
 */
export function useActionCenter() {
  const role = useAuthStore((s) => s.role);
  const canSeeCost = canViewCostPrice(role);
  const settingsQuery = useStoreSettings();
  const statsQuery = useAdminStats();
  const lateOrdersQuery = useAdminOrders({ ...PROBE, lateOnly: true });
  const atRiskOrdersQuery = useAdminOrders({ ...PROBE, atRiskOnly: true });
  const newOrdersQuery = useAdminOrders({ ...PROBE, status: 'new' });
  // The RMA queue the action centre counts: `ReturnEngine` parks new claims in
  // `pending_review`; the console retired in Phase 03, so these surface through
  // the order detail returns panel and the orders list filter.
  const returnsQuery = useRmas({ ...PROBE, status: 'pending_review' });
  const outOfStockQuery = useAdminProducts({ ...PROBE, stock: 'out', archived: false });
  const missingPricesQuery = useAdminProducts({ ...PROBE, health: 'missingPrices', archived: false });
  const missingPhotosQuery = useAdminProducts({ ...PROBE, health: 'missingPhotos', archived: false });
  const profitWarningsParams = { ...PROBE, health: 'profitWarnings', archived: false } as const;
  const profitWarningsQuery = useQuery({
    queryKey: queryKeys.admin.productsList(profitWarningsParams),
    queryFn: () => api.adminGetProducts(profitWarningsParams),
    enabled: canSeeCost,
    staleTime: 15_000,
  });
  const rulesQuery = usePromoRules();

  const stats = statsQuery.data;
  const items = buildActionCenter(
    {
      lateOrders: lateOrdersQuery.data?.total,
      outOfStock: outOfStockQuery.data?.total,
      failedOutbox: stats?.failedOutbox,
      newOrders: newOrdersQuery.data?.total,
      atRiskOrders: atRiskOrdersQuery.data?.total,
      pendingReturns: returnsQuery.data?.total,
      lowStock: stats?.products.lowStock,
      missingPrices: missingPricesQuery.data?.total,
      missingPhotos: missingPhotosQuery.data?.total,
      profitWarnings: profitWarningsQuery.data?.total,
      pendingReviews: stats?.pendingReviews,
      pendingCallbacks: stats?.pendingCallbacks,
      queuedOutbox: stats?.queuedOutbox,
      unreadChats: stats?.unreadChats,
      expiringPromotions: rulesQuery.data?.filter((rule) => isPromoRuleExpiringSoon(rule)).length,
    },
    { canViewCostPrice: canSeeCost },
  );

  const queries = [
    statsQuery,
    lateOrdersQuery,
    atRiskOrdersQuery,
    newOrdersQuery,
    returnsQuery,
    outOfStockQuery,
    missingPricesQuery,
    missingPhotosQuery,
    profitWarningsQuery,
    rulesQuery,
  ];
  const isLoading = queries.some((query) => query.isLoading);
  const isRefreshing = !isLoading && queries.some((query) => query.isFetching);
  const partialFailure = queries.some((query) => query.isError);

  const retry = () => {
    for (const query of queries) {
      if (query.isError) void query.refetch();
    }
  };

  const summary: ActionCenterSummary = summarizeActionCenter(items);

  return {
    items,
    summary,
    isLoading,
    isRefreshing,
    partialFailure,
    retry,
    canViewCostPrice: canSeeCost,
    lowStockThreshold: settingsQuery.data?.defaultLowStockThreshold ?? 3,
  } satisfies {
    items: ActionItem[];
    summary: ActionCenterSummary;
    isLoading: boolean;
    isRefreshing: boolean;
    partialFailure: boolean;
    retry: () => void;
    canViewCostPrice: boolean;
    lowStockThreshold: number;
  };
}
