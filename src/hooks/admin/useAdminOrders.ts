import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/apiClient';
import type { AdminOrdersParams, OrderStatus } from '../../services/types';

export function useAdminOrders(params: AdminOrdersParams = {}) {
  return useQuery({
    queryKey: ['admin', 'orders', params],
    queryFn: () => api.adminGetOrders(params),
  });
}

export function useAdminOrder(id: string) {
  return useQuery({
    queryKey: ['admin', 'order', id],
    queryFn: () => api.adminGetOrder(id),
    enabled: Boolean(id),
  });
}

export function useAdminUpdateOrderStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      status,
      note,
    }: {
      id: string;
      status: OrderStatus;
      note?: string;
    }) => api.adminUpdateOrderStatus(id, status, note),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'orders'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'order', vars.id] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
    },
  });
}
