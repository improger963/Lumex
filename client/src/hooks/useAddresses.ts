import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../lib/queryKeys';
import { api } from '../services/apiClient';
import type { AddressPayload } from '../services/types';
import { useAuthStore } from '../store/authStore';

export function useMyAddresses() {
  const userId = useAuthStore((s) => s.user?.id);
  return useQuery({
    queryKey: queryKeys.myAddresses(userId),
    queryFn: () => api.getMyAddresses(),
    enabled: Boolean(userId),
  });
}

export function useCreateAddress() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: AddressPayload) => api.createAddress(payload),
    onSuccess: () => {
      invalidateDomain(queryClient, 'userChanged');
    },
  });
}

export function useUpdateAddress() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: Partial<AddressPayload>;
    }) => api.updateAddress(id, payload),
    onSuccess: () => {
      invalidateDomain(queryClient, 'userChanged');
    },
  });
}

export function useDeleteAddress() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteAddress(id),
    onSuccess: () => {
      invalidateDomain(queryClient, 'userChanged');
    },
  });
}

export function useSetDefaultAddress() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.setDefaultAddress(id),
    onSuccess: () => {
      invalidateDomain(queryClient, 'userChanged');
    },
  });
}
