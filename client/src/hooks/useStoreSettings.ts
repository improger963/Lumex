import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../lib/queryKeys';
import { api } from '../services/apiClient';
import type { PublicStoreSettings, StoreSettings } from '../services/types';
import { useAuthStore } from '../store/authStore';

function useCanReadAdminSettings() {
  return useAuthStore((s) => s.sessionStatus === 'authenticated'
    && (s.role === 'admin' || s.role === 'manager')
    && Boolean(s.permissions?.some((p) => p === 'settings' || p === 'finance')));
}

export function useStoreSettings() {
  return useQuery({
    queryKey: queryKeys.storeSettings,
    queryFn: (): Promise<PublicStoreSettings> => api.getPublicSettings(),
    staleTime: 300_000,
    refetchOnMount: false,
  });
}

export function useAdminStoreSettings() {
  const enabled = useCanReadAdminSettings();
  return useQuery({
    queryKey: queryKeys.adminStoreSettings,
    queryFn: () => api.adminGetSettings(),
    enabled,
    staleTime: 30_000,
    refetchOnMount: false,
  });
}

// Operational staff without settings/finance access use the public projection.
export function useStaffStoreSettings() {
  const canReadAdmin = useCanReadAdminSettings();
  return useQuery({
    queryKey: canReadAdmin ? queryKeys.adminStoreSettings : queryKeys.storeSettings,
    queryFn: (): Promise<StoreSettings> => canReadAdmin
      ? api.adminGetSettings() : api.getPublicSettings(),
    staleTime: 30_000,
    refetchOnMount: false,
  });
}

export function useAdminUpdateSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    // `updatedAt` is server-owned metadata and never part of a save payload.
    mutationFn: (payload: Omit<StoreSettings, 'updatedAt'>) => api.adminUpdateSettings(payload),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.adminStoreSettings, data);
      invalidateDomain(queryClient, 'settingsChanged');
    },
  });
}
