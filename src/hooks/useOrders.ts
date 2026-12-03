import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/apiClient';
import type { CreateOrderPayload } from '../services/types';
import { useAuthStore } from '../store/authStore';

export function useCreateOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateOrderPayload) => api.createOrder(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'outbox'] });
      void queryClient.invalidateQueries({ queryKey: ['my-message-history'] });
      void queryClient.invalidateQueries({ queryKey: ['in-app-notifications'] });
    },
  });
}

export function useTrackOrder(orderId: string, phone: string) {
  return useQuery({
    queryKey: ['track-order', orderId, phone],
    queryFn: () => api.getOrder(orderId, phone),
    enabled: Boolean(orderId && phone),
  });
}

export function useMyOrders() {
  const userId = useAuthStore((s) => s.user?.id);
  return useQuery({
    queryKey: ['my-orders', userId],
    queryFn: () => api.getMyOrders(),
    enabled: Boolean(userId),
  });
}

export function useMyOrder(id: string) {
  const userId = useAuthStore((s) => s.user?.id);
  return useQuery({
    queryKey: ['my-order', userId, id],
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
      void queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      void queryClient.invalidateQueries({
        queryKey: ['my-order'],
      });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'outbox'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'back-in-stock'] });
      void queryClient.invalidateQueries({ queryKey: ['my-message-history'] });
      void queryClient.invalidateQueries({ queryKey: ['in-app-notifications'] });
      return updatedOrder;
    },
  });
}
