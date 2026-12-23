import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';

/** The windows §8 offers: today, week, month and an explicit custom range. */
export type SalesReportRange = 'today' | 'week' | 'month' | 'custom';

/**
 * Phase 03 §8 — the single sales report. Every metric is server-calculated from
 * authoritative records (orders, succeeded payment transactions, executed
 * refunds, frozen cost snapshots); the hook only picks a window and renders.
 * Unknown acquisition costs stay `unknown` server-side and are never zeroed.
 */
export function useSalesReport(
  range: SalesReportRange,
  custom?: { from?: string; to?: string },
) {
  const params =
    range === 'custom'
      ? { range, ...(custom?.from ? { from: custom.from } : {}), ...(custom?.to ? { to: custom.to } : {}) }
      : { range };
  return useQuery({
    queryKey: queryKeys.admin.salesReport.window(params),
    queryFn: () => api.adminSalesReport(params),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
}
