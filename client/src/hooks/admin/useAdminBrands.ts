import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import type { Brand, BrandPayload, CatalogLifecycleAction } from '../../services/types';

/**
 * Admin brand directory (BUG-001). Reads `/admin/catalog/brands`, which — unlike the
 * public `useBrands` — answers unpublished, deactivated and (with `archived`) soft-
 * deleted brands. Those rows own the UNIQUE slugs the create form is refused against,
 * so the operator must be able to see and restore them here.
 */
export function useAdminBrands(archived = false) {
  return useQuery({
    queryKey: queryKeys.adminBrands(archived),
    queryFn: () => api.adminListBrands(archived),
    staleTime: 30_000,
  });
}

export function useAdminCreateBrand() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: BrandPayload) => api.adminCreateBrand(payload),
    onSuccess: () => {
      invalidateDomain(queryClient, 'brandChanged');
    },
  });
}

export function useAdminUpdateBrand() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: Partial<BrandPayload>;
    }) => api.adminUpdateBrand(id, payload),
    onSuccess: (_res, vars) => {
      invalidateDomain(queryClient, 'brandChanged', { entityId: vars.id });
    },
  });
}

export function useAdminDeleteBrand() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminDeleteBrand(id),
    onSuccess: (_res, id) => {
      invalidateDomain(queryClient, 'brandChanged', { entityId: id });
    },
  });
}

/** POST /admin/catalog/brands/{id}/restore — un-trash an archived brand. */
export function useAdminRestoreBrand() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string): Promise<Brand> => api.adminRestoreBrand(id),
    onSuccess: (_res, id) => {
      invalidateDomain(queryClient, 'brandChanged', { entityId: id });
    },
  });
}

/**
 * POST /admin/catalog/brands/{id}/lifecycle (BUG-002). Separate archive/restore and
 * publish/unpublish verbs; restore never auto-publishes, and a visibility verb on an
 * archived brand is refused server-side so the UI keeps the actions honest.
 */
export function useAdminBrandLifecycle() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      action,
      expectedVersion,
    }: {
      id: string;
      action: CatalogLifecycleAction;
      expectedVersion?: number;
    }): Promise<Brand> => api.adminBrandLifecycle(id, action, expectedVersion),
    onSuccess: (_res, vars) => {
      invalidateDomain(queryClient, 'brandChanged', { entityId: vars.id });
    },
  });
}

/** POST /admin/catalog/brands/{id}/purge — permanent delete of an unused brand. */
export function useAdminPurgeBrand() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string): Promise<void> => api.adminPurgeBrand(id),
    onSuccess: (_res, id) => {
      invalidateDomain(queryClient, 'brandChanged', { entityId: id });
    },
  });
}
