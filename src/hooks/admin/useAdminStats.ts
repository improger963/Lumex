import { useQuery } from '@tanstack/react-query';
import { api } from '../../services/apiClient';

export function useAdminStats() {
  return useQuery({
    queryKey: ['admin', 'stats'],
    queryFn: () => api.adminGetStats(),
    staleTime: 60_000,
  });
}
