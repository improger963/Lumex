import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import type {
  BackendBestSellersReport,
  BackendCashFlowReport,
  BackendCustomerStatsReport,
  BackendDebtReport,
  BackendInventoryValueReport,
  BackendPayable,
  BackendProfitabilityReport,
  BackendProfitReport,
  BackendReceivable,
  BackendSalesReport,
  Paginated,
  Query,
  ReportRange,
} from '../../services/http/finance';

/**
 * V8.3.3 §5 — the authoritative §4 reporting surface.
 *
 * One hook per report endpoint; each returns the server payload unchanged. The
 * browser never re-aggregates, never extrapolates and never fills a gap with a
 * demo figure: an empty range renders as an empty table, and a transport failure
 * renders as the error state the page already owns.
 *
 * Hooks are dormant in demo mode (`enabled: false`), so an IndexedDB session
 * keeps its existing finance report and gains no fake server numbers.
 */

const isBackend = () => api.financeV83Api.isBackend();

/** Inclusive month window the §4 endpoints default to, mirrored for the UI. */
export function currentReportRange(): Required<ReportRange> {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return { from: iso(start), to: iso(now) };
}

export function useSalesReport(range: ReportRange = {}, granularity: 'day' | 'month' = 'day') {
  return useQuery<BackendSalesReport>({
    queryKey: queryKeys.admin.reports.sales({ ...range, granularity }),
    queryFn: () => api.financeV83Api.reportSales({ ...range, granularity }),
    enabled: isBackend(),
    staleTime: 60_000,
  });
}

export function useProfitReport(range: ReportRange = {}) {
  return useQuery<BackendProfitReport>({
    queryKey: queryKeys.admin.reports.profit(range),
    queryFn: () => api.financeV83Api.reportProfit(range),
    enabled: isBackend(),
    staleTime: 60_000,
  });
}

export function useCashFlowReport(range: ReportRange = {}) {
  return useQuery<BackendCashFlowReport>({
    queryKey: queryKeys.admin.reports.cashFlow(range),
    queryFn: () => api.financeV83Api.reportCashFlow(range),
    enabled: isBackend(),
    staleTime: 60_000,
  });
}

export function useCustomerDebtsReport(range: ReportRange = {}) {
  return useQuery<BackendDebtReport>({
    queryKey: queryKeys.admin.reports.customerDebts(range),
    queryFn: () => api.financeV83Api.reportCustomerDebts(range),
    enabled: isBackend(),
    staleTime: 60_000,
  });
}

export function useSupplierDebtsReport(range: ReportRange = {}) {
  return useQuery<BackendDebtReport>({
    queryKey: queryKeys.admin.reports.supplierDebts(range),
    queryFn: () => api.financeV83Api.reportSupplierDebts(range),
    enabled: isBackend(),
    staleTime: 60_000,
  });
}

/** Valued at moving weighted-average cost; uncosted SKUs report 0, never a guess. */
export function useInventoryValueReport() {
  return useQuery<BackendInventoryValueReport>({
    queryKey: queryKeys.admin.reports.inventoryValue,
    queryFn: () => api.financeV83Api.reportInventoryValue(),
    enabled: isBackend(),
    staleTime: 60_000,
  });
}

export function useBestSellersReport(range: ReportRange = {}) {
  return useQuery<BackendBestSellersReport>({
    queryKey: queryKeys.admin.reports.bestSellers(range),
    queryFn: () => api.financeV83Api.reportBestSellers(range),
    enabled: isBackend(),
    staleTime: 60_000,
  });
}

export function useProductProfitabilityReport(range: ReportRange = {}) {
  return useQuery<BackendProfitabilityReport>({
    queryKey: queryKeys.admin.reports.productProfitability(range),
    queryFn: () => api.financeV83Api.reportProductProfitability(range),
    enabled: isBackend(),
    staleTime: 60_000,
  });
}

export function useCustomerStatsReport(range: ReportRange = {}) {
  return useQuery<BackendCustomerStatsReport>({
    queryKey: queryKeys.admin.reports.customerStats(range),
    queryFn: () => api.financeV83Api.reportCustomerStats(range),
    enabled: isBackend(),
    staleTime: 60_000,
  });
}

// -----------------------------------------------------------------------------
// Ledger drill-downs (the report pages link into these, they are not re-summed)
// -----------------------------------------------------------------------------

export function useReceivableLedger(params: Query = {}) {
  return useQuery<Paginated<BackendReceivable>>({
    queryKey: queryKeys.admin.reports.receivables(params),
    queryFn: () => api.financeV83Api.listReceivables(params),
    enabled: isBackend(),
    staleTime: 30_000,
  });
}

export function usePayableLedger(params: Query = {}) {
  return useQuery<Paginated<BackendPayable>>({
    queryKey: queryKeys.admin.reports.payables(params),
    queryFn: () => api.financeV83Api.listPayables(params),
    enabled: isBackend(),
    staleTime: 30_000,
  });
}
