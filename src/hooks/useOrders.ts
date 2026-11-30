import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/apiClient';
import type { CreateOrderPayload } from '../services/types';

export function useCreateOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateOrderPayload) => api.createOrder(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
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
  return useQuery({
    queryKey: ['my-orders'],
    queryFn: () => api.getMyOrders(),
  });
}
