import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import type { AdminStatsPeriod } from '../../services/types';

export function useAdminStats(period: AdminStatsPeriod = 30) {
  return useQuery({
    queryKey: queryKeys.admin.stats(period),
    queryFn: () => api.adminGetStats(period),
    staleTime: 15_000,
  });
}
