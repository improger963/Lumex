import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../lib/queryKeys';
import { api } from '../services/apiClient';
import type {
  PublicStoreSettings,
  StoreSettings,
  StoreSettingsPatch,
} from '../services/types';
import { useAuthStore } from '../store/authStore';

function useCanReadAdminSettings() {
  // Phase 03 — the `finance` permission was retired with the accounting console;
  // reading admin store settings now gates solely on the `settings` grant.
  return useAuthStore((s) => s.sessionStatus === 'authenticated'
    && (s.role === 'admin' || s.role === 'manager')
    && Boolean(s.permissions?.some((p) => p === 'settings')));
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
    // Phase 05 §8: a tab sends only the keys it owns. `updatedAt` is server-owned
    // metadata and never part of a save payload.
    mutationFn: (payload: StoreSettingsPatch) => api.adminUpdateSettings(payload),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.adminStoreSettings, data);
      invalidateDomain(queryClient, 'settingsChanged');
    },
  });
}

/**
 * BUG-013 — read-only report of where the authoritative settings document and
 * the legacy sources (env catalogue, delivery-engine tables) still disagree.
 * The endpoint is `can.permission:delivery`, so the query is gated on that
 * capability: staff without it never fire the request and never see the panel.
 * The report is informational only — it never picks a winner or writes back.
 */
export function useDeliveryConfigConflicts() {
  const canRead = useAuthStore((s) => s.sessionStatus === 'authenticated'
    && (s.role === 'admin' || s.role === 'manager')
    && Boolean(s.permissions?.some((p) => p === 'delivery')));
  return useQuery({
    queryKey: queryKeys.deliveryConfigConflicts,
    queryFn: () => api.commerceV7Api.adminGetDeliveryConfigConflicts(),
    enabled: canRead,
    staleTime: 30_000,
    retry: false,
  });
}
