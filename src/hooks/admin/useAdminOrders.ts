import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { api } from '../../services/apiClient';
import type {
  AdminOrdersParams,
  Order,
  OrderStatus,
  Paginated,
  PaymentStatus,
} from '../../services/types';

export function useAdminOrders(params: AdminOrdersParams = {}) {
  return useQuery({
    queryKey: ['admin', 'orders', params],
    queryFn: () => api.adminGetOrders(params),
    placeholderData: keepPreviousData,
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
    onMutate: async ({ id, status }) => {
      await queryClient.cancelQueries({ queryKey: ['admin', 'orders'] });
      const previousLists = queryClient.getQueriesData<Paginated<Order>>({
        queryKey: ['admin', 'orders'],
      });
      const previousDetail = queryClient.getQueryData<Order>([
        'admin',
        'order',
        id,
      ]);

      queryClient.setQueriesData<Paginated<Order>>(
        { queryKey: ['admin', 'orders'] },
        (old) => {
          if (!old) return old;
          return {
            ...old,
            items: old.items.map((o) => (o.id === id ? { ...o, status } : o)),
          };
        },
      );
      if (previousDetail) {
        queryClient.setQueryData<Order>(['admin', 'order', id], {
          ...previousDetail,
          status,
        });
      }
      return { previousLists, previousDetail };
    },
    onError: (_err, vars, ctx) => {
      if (ctx?.previousLists) {
        for (const [key, data] of ctx.previousLists) {
          queryClient.setQueryData(key, data);
        }
      }
      if (ctx?.previousDetail) {
        queryClient.setQueryData(
          ['admin', 'order', vars.id],
          ctx.previousDetail,
        );
      }
    },
    onSettled: (_data, _err, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'orders'] });
      void queryClient.invalidateQueries({
        queryKey: ['admin', 'order', vars.id],
      });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      void queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['my-order', vars.id] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'outbox'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'back-in-stock'] });
      void queryClient.invalidateQueries({ queryKey: ['in-app-notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['my-message-history'] });
    },
  });
}

export function useAdminUpdateOrderNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, note }: { id: string; note: string }) =>
      api.adminUpdateOrderNote(id, note),
    onSuccess: (updated, vars) => {
      queryClient.setQueryData(['admin', 'order', vars.id], updated);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'orders'] });
    },
  });
}

export function useAdminCancelOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminCancelOrder(id),
    onSuccess: (updated, id) => {
      queryClient.setQueryData(['admin', 'order', id], updated);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'orders'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['my-order', id] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'outbox'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'back-in-stock'] });
      void queryClient.invalidateQueries({ queryKey: ['in-app-notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['my-message-history'] });
    },
  });
}

export function useAdminBulkUpdateOrderStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ ids, status }: { ids: string[]; status: OrderStatus }) =>
      api.adminBulkUpdateOrderStatus(ids, status),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'orders'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'outbox'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'back-in-stock'] });
      void queryClient.invalidateQueries({ queryKey: ['in-app-notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['my-message-history'] });
    },
  });
}

export function useAdminUpdateOrderPaymentStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      paymentStatus,
    }: {
      id: string;
      paymentStatus: PaymentStatus;
    }) => api.adminUpdateOrderPaymentStatus(id, paymentStatus),
    onSuccess: (updated, vars) => {
      queryClient.setQueryData(['admin', 'order', vars.id], updated);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'orders'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      void queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['my-order', vars.id] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'outbox'] });
      void queryClient.invalidateQueries({ queryKey: ['in-app-notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['my-message-history'] });
    },
  });
}

