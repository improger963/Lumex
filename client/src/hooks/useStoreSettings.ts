import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../lib/queryKeys';
import { api } from '../services/apiClient';
import type { StoreSettings } from '../services/types';

export function useStoreSettings() {
  return useQuery({
    queryKey: queryKeys.storeSettings,
    queryFn: () => api.adminGetSettings(),
    staleTime: 30_000,
  });
}

export function useAdminUpdateSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: StoreSettings) => api.adminUpdateSettings(payload),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.storeSettings, data);
      invalidateDomain(queryClient, 'settingsChanged');
    },
  });
}
