import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import type { CatalogLifecycleAction, Category, CategoryPayload } from '../../services/types';

/**
 * Admin category tree (BUG-001). Reads `/admin/catalog/categories` so unpublished,
 * deactivated and archived nodes — the rows that reserve a taken slug — are visible
 * and restorable, which the public `useCategories` hides.
 */
export function useAdminCategories(archived = false) {
  return useQuery({
    queryKey: queryKeys.adminCategories(archived),
    queryFn: () => api.adminListCategories(archived),
    staleTime: 30_000,
  });
}

export function useAdminCreateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CategoryPayload) => api.adminCreateCategory(payload),
    onSuccess: () => {
      invalidateDomain(queryClient, 'categoryChanged');
    },
  });
}

export function useAdminUpdateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: Partial<CategoryPayload>;
    }) => api.adminUpdateCategory(id, payload),
    onSuccess: (_res, vars) => {
      invalidateDomain(queryClient, 'categoryChanged', { entityId: vars.id });
    },
  });
}

export function useAdminDeleteCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminDeleteCategory(id),
    onSuccess: (_res, id) => {
      invalidateDomain(queryClient, 'categoryChanged', { entityId: id });
    },
  });
}

export function useAdminReorderCategories() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      parentId,
      orderedIds,
    }: {
      parentId: string | null;
      orderedIds: string[];
    }) => api.adminReorderCategories(parentId, orderedIds),
    onSuccess: (nextCategories) => {
      queryClient.setQueryData(queryKeys.categories, nextCategories);
      invalidateDomain(queryClient, 'categoryChanged');
    },
  });
}

/** POST /admin/catalog/categories/{id}/restore — un-trash an archived node. */
export function useAdminRestoreCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string): Promise<Category> => api.adminRestoreCategory(id),
    onSuccess: (_res, id) => {
      invalidateDomain(queryClient, 'categoryChanged', { entityId: id });
    },
  });
}

/**
 * POST /admin/catalog/categories/{id}/lifecycle (BUG-002). The category tree keeps its
 * own guards: archive is reversible, restore never republishes, and a visibility verb
 * on an archived node is refused so the operator acts on the real current state.
 */
export function useAdminCategoryLifecycle() {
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
    }): Promise<Category> => api.adminCategoryLifecycle(id, action, expectedVersion),
    onSuccess: (_res, vars) => {
      invalidateDomain(queryClient, 'categoryChanged', { entityId: vars.id });
    },
  });
}

/** POST /admin/catalog/categories/{id}/purge — permanent delete of an unused node. */
export function useAdminPurgeCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string): Promise<void> => api.adminPurgeCategory(id),
    onSuccess: (_res, id) => {
      invalidateDomain(queryClient, 'categoryChanged', { entityId: id });
    },
  });
}
