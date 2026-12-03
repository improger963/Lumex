import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { api } from '../../services/apiClient';
import type {
  AdminDiscountsParams,
  AdminProduct,
  GetProductsParams,
  Paginated,
  ProductPayload,
} from '../../services/types';

export function useAdminProducts(params: GetProductsParams = {}) {
  return useQuery({
    queryKey: ['admin', 'products', params],
    queryFn: () => api.adminGetProducts(params),
    placeholderData: keepPreviousData,
  });
}

export function useAdminProduct(id: string) {
  return useQuery({
    queryKey: ['admin', 'product', id],
    queryFn: () => api.adminGetProduct(id),
    enabled: Boolean(id),
  });
}

export function useAdminOrderProductIds() {
  return useQuery({
    queryKey: ['admin', 'order-product-ids'],
    queryFn: () => api.adminGetOrderProductIds(),
    staleTime: 30_000,
  });
}

export function useAdminCreateProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: ProductPayload) => api.adminCreateProduct(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'discounts'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
    },
  });
}

export function useAdminUpdateProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: Partial<ProductPayload>;
    }) => api.adminUpdateProduct(id, payload),
    onSuccess: (updated, vars) => {
      queryClient.setQueryData(['admin', 'product', vars.id], updated);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'discounts'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['product'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'back-in-stock'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'outbox'] });
      void queryClient.invalidateQueries({ queryKey: ['in-app-notifications'] });
    },
  });
}

export function useAdminDeleteProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminDeleteProduct(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'discounts'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
    },
  });
}

export function useAdminToggleProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminToggleProduct(id),
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ['admin', 'products'] });
      const previous = queryClient.getQueriesData<Paginated<AdminProduct>>({
        queryKey: ['admin', 'products'],
      });
      queryClient.setQueriesData<Paginated<AdminProduct>>(
        { queryKey: ['admin', 'products'] },
        (old) => {
          if (!old) return old;
          return {
            ...old,
            items: old.items.map((p) =>
              p.id === id ? { ...p, active: !p.active } : p,
            ),
          };
        },
      );
      return { previous };
    },
    onError: (_err, _id, ctx) => {
      if (ctx?.previous) {
        for (const [key, data] of ctx.previous) {
          queryClient.setQueryData(key, data);
        }
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
    },
  });
}

export function useAdminBulkToggleProducts() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ ids, active }: { ids: string[]; active: boolean }) =>
      api.adminBulkToggleProducts(ids, active),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
    },
  });
}

export function useAdminBulkDeleteProducts() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => api.adminBulkDeleteProducts(ids),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
    },
  });
}

export function useAdminBulkUpdateMarkup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      ids,
      markupPercent,
    }: {
      ids: string[];
      markupPercent: number;
    }) => api.adminBulkUpdateMarkup(ids, markupPercent),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'product'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'discounts'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['product'] });
    },
  });
}

export function useAdminDiscounts(params: AdminDiscountsParams = {}) {
  return useQuery({
    queryKey: ['admin', 'discounts', params],
    queryFn: () => api.adminGetDiscounts(params),
    placeholderData: keepPreviousData,
  });
}

export function useAdminBulkToggleDiscount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ ids, active }: { ids: string[]; active: boolean }) =>
      api.adminBulkToggleDiscount(ids, active),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'discounts'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'product'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['product'] });
    },
  });
}

export function useAdminBulkDeleteDiscount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => api.adminBulkDeleteDiscount(ids),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'discounts'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'product'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['product'] });
    },
  });
}

export function useAdminDuplicateProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminDuplicateProduct(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}

export function useAdminBulkUpdateProducts() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      ids,
      patch,
    }: {
      ids: string[];
      patch: Parameters<typeof api.adminBulkUpdateProducts>[1];
    }) => api.adminBulkUpdateProducts(ids, patch),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'product'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'discounts'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['product'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'back-in-stock'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'outbox'] });
      void queryClient.invalidateQueries({ queryKey: ['in-app-notifications'] });
    },
  });
}

export function useAdminImportProductsCsv() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (rows: ProductPayload[]) => api.adminImportProductsCsv(rows),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'back-in-stock'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'outbox'] });
      void queryClient.invalidateQueries({ queryKey: ['in-app-notifications'] });
    },
  });
}

export function useAdminStockMovements(productId?: string) {
  return useQuery({
    queryKey: ['admin', 'stock-movements', productId ?? 'all'],
    queryFn: () => api.adminGetStockMovements(productId),
  });
}

export function useAdminAdjustStock() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: Parameters<typeof api.adminAdjustStock>[0]) =>
      api.adminAdjustStock(params),
    onSuccess: (updated) => {
      queryClient.setQueryData(['admin', 'product', updated.id], updated);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stock-movements'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['product'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'back-in-stock'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'outbox'] });
      void queryClient.invalidateQueries({ queryKey: ['in-app-notifications'] });
    },
  });
}

export function useAdminUpdateLowStockThreshold() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      productId,
      threshold,
    }: {
      productId: string;
      threshold: number;
    }) => api.adminUpdateLowStockThreshold(productId, threshold),
    onSuccess: (updated) => {
      queryClient.setQueryData(['admin', 'product', updated.id], updated);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}

