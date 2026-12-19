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
import type { ManualOrderInput, ManualOrderPlaceInput, ManualOrderQuote } from '../../services/http/orders';

export function useAdminOrders(params: AdminOrdersParams = {}, staleTime = 15_000) {
  return useQuery({
    queryKey: queryKeys.admin.ordersList(params),
    queryFn: () => api.adminGetOrders(params),
    staleTime,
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
    mutationFn: ({
      id,
      reason,
      expectedVersion,
    }: {
      id: string;
      reason: string;
      expectedVersion?: number;
    }) => api.adminCancelOrder(id, { reason, expectedVersion }),
    onSuccess: (updated, vars) => {
      queryClient.setQueryData(queryKeys.admin.order(vars.id), updated);
      invalidateDomain(queryClient, 'orderChanged', { entityId: vars.id });
    },
  });
}

export function useAdminBulkUpdateOrderStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      ids,
      status,
      reason,
    }: {
      ids: string[];
      status: OrderStatus;
      reason?: string;
    }) => api.adminBulkUpdateOrderStatus(ids, status, { reason }),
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

/** Read-only staff quote using the same pipeline as public checkout. */
export function useAdminQuoteOrder() {
  return useMutation({ mutationFn: (input: ManualOrderInput) => api.adminQuoteOrder(input) });
}

/**
 * Manual-order commit. The caller supplies the previously-quoted fingerprint
 * so the write fails closed when prices, stock, settings or the coupon drift
 * between quote and confirm.
 */
export function useAdminCreateManualOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ManualOrderPlaceInput) => api.adminCreateOrder(input),
    onSuccess: () => {
      invalidateDomain(queryClient, 'orderChanged');
      invalidateDomain(queryClient, 'stockChanged');
    },
  });
}

export type { ManualOrderQuote as AdminQuote, ManualOrderInput as AdminQuoteInput };
