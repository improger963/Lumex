import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../../lib/queryKeys';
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
    queryKey: queryKeys.admin.ordersList(params),
    queryFn: () => api.adminGetOrders(params),
    staleTime: 15_000,
    placeholderData: keepPreviousData,
  });
}

export function useAdminOrder(id: string) {
  return useQuery({
    queryKey: queryKeys.admin.order(id),
    queryFn: () => api.adminGetOrder(id),
    enabled: Boolean(id),
    staleTime: 10_000,
  });
}

export function useAdminUpdateOrderStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      status,
      note,
      expectedVersion,
    }: {
      id: string;
      status: OrderStatus;
      note?: string;
      expectedVersion?: number;
    }) => api.adminUpdateOrderStatus(id, status, note, { expectedVersion }),
    onMutate: async ({ id, status }) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.admin.orders });
      const previousLists = queryClient.getQueriesData<Paginated<Order>>({
        queryKey: queryKeys.admin.orders,
      });
      const previousDetail = queryClient.getQueryData<Order>(
        queryKeys.admin.order(id),
      );

      queryClient.setQueriesData<Paginated<Order>>(
        { queryKey: queryKeys.admin.orders },
        (old) => {
          if (!old) return old;
          return {
            ...old,
            items: old.items.map((o) => (o.id === id ? { ...o, status } : o)),
          };
        },
      );
      if (previousDetail) {
        queryClient.setQueryData<Order>(queryKeys.admin.order(id), {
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
          queryKeys.admin.order(vars.id),
          ctx.previousDetail,
        );
      }
    },
    onSuccess: (updated, vars) => {
      queryClient.setQueryData(queryKeys.admin.order(vars.id), updated);
      invalidateDomain(queryClient, 'orderChanged', { entityId: vars.id });
    },
  });
}

export function useAdminUpdateOrderNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      note,
      expectedVersion,
    }: {
      id: string;
      note: string;
      expectedVersion?: number;
    }) => api.adminUpdateOrderNote(id, note, { expectedVersion }),
    onSuccess: (updated, vars) => {
      queryClient.setQueryData(queryKeys.admin.order(vars.id), updated);
      invalidateDomain(queryClient, 'orderChanged', { entityId: vars.id });
    },
  });
}

export function useAdminAdjustOrderPromise() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      minDate,
      maxDate,
      reason,
      expectedVersion,
    }: {
      id: string;
      minDate: string;
      maxDate: string;
      reason: string;
      expectedVersion?: number;
    }) =>
      api.adminAdjustOrderPromise(id, { minDate, maxDate, reason }, { expectedVersion }),
    onSuccess: (updated, vars) => {
      queryClient.setQueryData(queryKeys.admin.order(vars.id), updated);
      invalidateDomain(queryClient, 'deliveryChanged', { entityId: vars.id });
    },
  });
}

export function useAdminCancelOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminCancelOrder(id),
    onSuccess: (updated, id) => {
      queryClient.setQueryData(queryKeys.admin.order(id), updated);
      invalidateDomain(queryClient, 'orderChanged', { entityId: id });
    },
  });
}

export function useAdminBulkUpdateOrderStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ ids, status }: { ids: string[]; status: OrderStatus }) =>
      api.adminBulkUpdateOrderStatus(ids, status),
    onSuccess: () => {
      invalidateDomain(queryClient, 'orderChanged');
    },
  });
}

export function useAdminUpdateOrderPaymentStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      paymentStatus,
      expectedVersion,
    }: {
      id: string;
      paymentStatus: PaymentStatus;
      expectedVersion?: number;
    }) => api.adminUpdateOrderPaymentStatus(id, paymentStatus, { expectedVersion }),
    onSuccess: (updated, vars) => {
      queryClient.setQueryData(queryKeys.admin.order(vars.id), updated);
      invalidateDomain(queryClient, 'orderChanged', { entityId: vars.id });
    },
  });
}
