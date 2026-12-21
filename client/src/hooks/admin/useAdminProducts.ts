import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import type {
  AdminDiscountsParams,
  AdminProduct,
  GetProductsParams,
  Paginated,
  Product,
  ProductPayload,
} from '../../services/types';

export function useAdminProducts(params: GetProductsParams = {}, enabled = true) {
  return useQuery({
    queryKey: queryKeys.admin.productsList(params),
    queryFn: () => api.adminGetProducts(params),
    enabled,
    staleTime: 15_000,
    placeholderData: keepPreviousData,
  });
}

export function useAdminProduct(id: string) {
  return useQuery({
    queryKey: queryKeys.admin.product(id),
    queryFn: () => api.adminGetProduct(id),
    enabled: Boolean(id),
    staleTime: 10_000,
  });
}

export function useAdminOrderProductIds() {
  return useQuery({
    queryKey: queryKeys.admin.orderProductIds,
    queryFn: () => api.adminGetOrderProductIds(),
    staleTime: 30_000,
  });
}

export function useAdminCreateProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: ProductPayload) => api.adminCreateProduct(payload),
    onSuccess: (created) => {
      invalidateDomain(queryClient, 'productChanged', { entityId: created.id });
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
      queryClient.setQueryData(queryKeys.admin.product(vars.id), updated);
      invalidateDomain(queryClient, 'productChanged', { entityId: vars.id });
    },
  });
}

export function useAdminDeleteProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminDeleteProduct(id),
    onSuccess: (_res, id) => {
      invalidateDomain(queryClient, 'productChanged', { entityId: id });
    },
  });
}

export function useAdminRestoreProducts() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (products: Product[]) => api.adminRestoreProducts(products),
    onSuccess: () => {
      invalidateDomain(queryClient, 'productChanged');
    },
  });
}

export function useAdminToggleProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminToggleProduct(id),
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.admin.products });
      const previous = queryClient.getQueriesData<Paginated<AdminProduct>>({
        queryKey: queryKeys.admin.products,
      });
      queryClient.setQueriesData<Paginated<AdminProduct>>(
        { queryKey: queryKeys.admin.products },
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
    onSettled: (_data, err, id) => {
      if (!err) {
        invalidateDomain(queryClient, 'productChanged', { entityId: id });
      }
    },
  });
}

export function useAdminBulkToggleProducts() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ ids, active }: { ids: string[]; active: boolean }) =>
      api.adminBulkToggleProducts(ids, active),
    onSuccess: () => {
      invalidateDomain(queryClient, 'productChanged');
    },
  });
}

export function useAdminBulkDeleteProducts() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => api.adminBulkDeleteProducts(ids),
    onSuccess: () => {
      invalidateDomain(queryClient, 'productChanged');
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
      invalidateDomain(queryClient, 'priceChanged');
    },
  });
}

export function useAdminDiscounts(params: AdminDiscountsParams = {}) {
  return useQuery({
    queryKey: queryKeys.admin.discountsList(params),
    queryFn: () => api.adminGetDiscounts(params),
    staleTime: 15_000,
    placeholderData: keepPreviousData,
  });
}

export function useAdminBulkToggleDiscount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ ids, active }: { ids: string[]; active: boolean }) =>
      api.adminBulkToggleDiscount(ids, active),
    onSuccess: () => {
      // Toggling a campaign moves live money, so the price card and the campaign
      // lists have to miss as well — `discountChanged` alone leaves the storefront
      // quoting the old price until its TTL runs out (BUG-017, §34).
      invalidateDomain(queryClient, 'pricingChanged');
      invalidateDomain(queryClient, 'discountChanged');
    },
  });
}

export function useAdminBulkDeleteDiscount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => api.adminBulkDeleteDiscount(ids),
    onSuccess: () => {
      invalidateDomain(queryClient, 'pricingChanged');
      invalidateDomain(queryClient, 'discountChanged');
    },
  });
}

export function useAdminProductOperation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: Parameters<typeof api.adminRunProductOperation>[0]) => api.adminRunProductOperation(request, false),
    onSuccess: () => invalidateDomain(queryClient, 'productChanged'),
  });
}

export function useAdminDuplicateProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminDuplicateProduct(id),
    onSuccess: (created) => {
      invalidateDomain(queryClient, 'productChanged', { entityId: created.id });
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
      invalidateDomain(queryClient, 'productChanged');
    },
  });
}

export function useAdminValidateProductsCsv() {
  return useMutation({
    mutationFn: (rows: Record<string, string>[]) =>
      api.adminValidateProductsCsv(rows),
  });
}

export function useAdminImportProductsCsv() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (rows: ProductPayload[]) => api.adminImportProductsCsv(rows),
    onSuccess: () => {
      invalidateDomain(queryClient, 'productChanged');
    },
  });
}

export function useAdminStockMovements(productId?: string) {
  return useQuery({
    queryKey: queryKeys.admin.stockMovements(productId ?? 'all'),
    queryFn: () => api.adminGetStockMovements(productId),
  });
}

export function useAdminAdjustStock() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: Parameters<typeof api.adminAdjustStock>[0]) =>
      api.adminAdjustStock(params),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKeys.admin.product(updated.id), updated);
      invalidateDomain(queryClient, 'stockChanged', { entityId: updated.id });
    },
  });
}

export function useAdminUpdateLowStockThreshold() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      productId,
      threshold,
      operationId,
      expectedVersion,
    }: {
      productId: string;
      threshold: number;
      operationId: string;
      expectedVersion: number;
    }) => api.adminUpdateLowStockThreshold(productId, threshold, { operationId, expectedVersion }),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKeys.admin.product(updated.id), updated);
      invalidateDomain(queryClient, 'stockChanged', { entityId: updated.id });
    },
  });
}
