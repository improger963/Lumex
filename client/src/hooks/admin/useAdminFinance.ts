import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import type {
  AdminStatsPeriod,
  FinanceSettings,
  FinanceSimulatorInput,
  StoreSettings,
} from '../../services/types';

export function useAdminFinance(period: AdminStatsPeriod = 30) {
  return useQuery({
    queryKey: queryKeys.admin.finance(period),
    queryFn: () => api.adminGetFinance(period),
    staleTime: 30_000,
  });
}

/**
 * Read-only what-if price simulation. The result is never applied to products —
 * the owner reviews the projected contribution and break-even first.
 */
export function useFinanceSimulator(
  period: AdminStatsPeriod,
  input: FinanceSimulatorInput,
) {
  return useQuery({
    queryKey: queryKeys.admin.financeSimulator(period, input),
    queryFn: () => api.adminSimulatePriceChange(input, period),
    staleTime: 15_000,
  });
}

export function useAdminUpdateFinanceSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: Partial<FinanceSettings>) =>
      api.adminUpdateFinanceSettings(payload),
    onSuccess: (data: StoreSettings) => {
      queryClient.setQueryData(queryKeys.adminStoreSettings, data);
      invalidateDomain(queryClient, 'settingsChanged');
    },
  });
}
