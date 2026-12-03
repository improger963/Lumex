import { useQuery } from '@tanstack/react-query';
import { api } from '../../services/apiClient';
import type { AdminStatsPeriod } from '../../services/types';

export function useAdminStats(period: AdminStatsPeriod = 30) {
  return useQuery({
    queryKey: ['admin', 'stats', period],
    queryFn: () => api.adminGetStats(period),
    staleTime: 60_000,
  });
}
