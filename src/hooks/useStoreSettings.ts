import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/apiClient';
import type { StoreSettings } from '../services/types';

export function useStoreSettings() {
  return useQuery({
    queryKey: ['store-settings'],
    queryFn: () => api.adminGetSettings(),
    staleTime: 60_000,
  });
}

export function useAdminUpdateSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: StoreSettings) => api.adminUpdateSettings(payload),
    onSuccess: (data) => {
      queryClient.setQueryData(['store-settings'], data);
      void queryClient.invalidateQueries({ queryKey: ['store-settings'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}
