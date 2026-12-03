import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../lib/queryKeys';
import { api } from '../services/apiClient';
import type { CreateOrderPayload } from '../services/types';
import { useAuthStore } from '../store/authStore';

export function useCreateOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateOrderPayload) => api.createOrder(payload),
    onSuccess: () => {
      invalidateDomain(queryClient, 'orderChanged');
    },
  });
}

export function useTrackOrder(orderId: string, phone: string) {
  return useQuery({
    queryKey: queryKeys.trackOrder(orderId, phone),
    queryFn: () => api.getOrder(orderId, phone),
    enabled: Boolean(orderId && phone),
  });
}

export function useMyOrders() {
  const userId = useAuthStore((s) => s.user?.id);
  return useQuery({
    queryKey: queryKeys.myOrders(userId),
    queryFn: () => api.getMyOrders(),
    enabled: Boolean(userId),
  });
}

export function useMyOrder(id: string) {
  const userId = useAuthStore((s) => s.user?.id);
  return useQuery({
    queryKey: queryKeys.myOrder(userId, id),
    queryFn: () => api.getMyOrder(id),
    enabled: Boolean(userId && id),
    retry: false,
  });
}

export function useCancelMyOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.cancelMyOrder(id),
    onSuccess: (updatedOrder) => {
      invalidateDomain(queryClient, 'orderChanged', { entityId: updatedOrder.id });
      return updatedOrder;
    },
  });
}
