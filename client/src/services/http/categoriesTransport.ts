import * as mock from '../mockApi';
import type { Category, CategoryPayload } from '../types';
import * as http from './categories';
import { getApiTransport } from './client';

/**
 * Transport selector for the categories slice.
 *
 * `VITE_API_TRANSPORT=mock` (default) → every call goes to IndexedDB, byte for
 * byte as before.
 *
 * `VITE_API_TRANSPORT=http` → reads go to `/catalog/categories` and writes to
 * `/admin/catalog/categories`, and a
 * failing backend call is surfaced UNCHANGED. There is deliberately **no fallback
 * to the local mock** (§6): an unreachable server must never silently present demo
 * categories as if they were real. A real API answer — including
 * `409 SLUG_TAKEN` — is surfaced unchanged, because that is data the UI must
 * react to.
 *
 * The result still carries its `source` so the facade knows whether it owns
 * realtime publishing: in backend mode the server announces the change over
 * Reverb, so the facade must not echo it.
 */

export type CategoryDataSource = 'http' | 'mock';

export interface CategoryResult<T> {
  value: T;
  source: CategoryDataSource;
}

async function dispatch<T>(
  remote: () => Promise<T>,
  local: () => Promise<T>,
): Promise<CategoryResult<T>> {
  if (getApiTransport() !== 'http') {
    return { value: await local(), source: 'mock' };
  }
  return { value: await remote(), source: 'http' };
}

export const categoriesTransport = {
  getCategories(): Promise<CategoryResult<Category[]>> {
    return dispatch(http.fetchCategories, mock.getCategories);
  },

  adminCreateCategory(payload: CategoryPayload): Promise<CategoryResult<Category>> {
    return dispatch(
      () => http.createCategory(payload),
      () => mock.adminCreateCategory(payload),
    );
  },

  adminUpdateCategory(
    id: string,
    payload: Partial<CategoryPayload>,
  ): Promise<CategoryResult<Category>> {
    return dispatch(
      () => http.updateCategory(id, payload),
      () => mock.adminUpdateCategory(id, payload),
    );
  },

  adminDeleteCategory(id: string): Promise<CategoryResult<void>> {
    return dispatch(
      () => http.deleteCategory(id),
      () => mock.adminDeleteCategory(id),
    );
  },

  adminReorderCategories(
    parentId: string | null,
    orderedIds: string[],
  ): Promise<CategoryResult<Category[]>> {
    return dispatch(
      () => http.reorderCategories(parentId, orderedIds),
      () => mock.adminReorderCategories(parentId, orderedIds),
    );
  },
};
