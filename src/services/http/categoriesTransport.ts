import * as mock from '../mockApi';
import type { Category, CategoryPayload } from '../types';
import * as http from './categories';
import { getApiTransport, isTransportFailure, recordFallback } from './client';

/**
 * Transport selector for the categories slice.
 *
 * `VITE_API_TRANSPORT=mock` (default) → every call goes to IndexedDB, byte for
 * byte as before.
 *
 * `VITE_API_TRANSPORT=http` → reads and writes go to `/api/v1/categories`. If the
 * backend cannot be reached at all (DNS/CORS/timeout/not running) the call falls
 * back to the local mock so the storefront keeps working; a real API answer —
 * including `409 SLUG_TAKEN` — is surfaced unchanged, because that is data the UI
 * must react to.
 *
 * The result carries its `source` so the facade knows whether it still owns
 * realtime publishing (mock) or the server already did it.
 */

export type CategoryDataSource = 'http' | 'mock';

export interface CategoryResult<T> {
  value: T;
  source: CategoryDataSource;
}

let fallbackNoticeShown = false;

async function dispatch<T>(
  path: string,
  method: string,
  remote: () => Promise<T>,
  local: () => Promise<T>,
): Promise<CategoryResult<T>> {
  if (getApiTransport() !== 'http') {
    return { value: await local(), source: 'mock' };
  }

  try {
    return { value: await remote(), source: 'http' };
  } catch (error) {
    if (!isTransportFailure(error)) {
      throw error;
    }
    if (!fallbackNoticeShown) {
      fallbackNoticeShown = true;
      // One line, once per session: the storefront is still fully functional.
      console.info(
        '[lumex] Backend unreachable — categories fell back to local mock data.',
        error instanceof Error ? error.message : error,
      );
    }
    recordFallback({
      method,
      path,
      status: null,
      durationMs: 0,
      requestId: null,
      code: 'MOCK_FALLBACK',
    });
    return { value: await local(), source: 'mock' };
  }
}

export const categoriesTransport = {
  getCategories(): Promise<CategoryResult<Category[]>> {
    return dispatch('/categories', 'GET', http.fetchCategories, mock.getCategories);
  },

  adminCreateCategory(payload: CategoryPayload): Promise<CategoryResult<Category>> {
    return dispatch(
      '/categories',
      'POST',
      () => http.createCategory(payload),
      () => mock.adminCreateCategory(payload),
    );
  },

  adminUpdateCategory(
    id: string,
    payload: Partial<CategoryPayload>,
  ): Promise<CategoryResult<Category>> {
    return dispatch(
      `/categories/${id}`,
      'PATCH',
      () => http.updateCategory(id, payload),
      () => mock.adminUpdateCategory(id, payload),
    );
  },

  adminDeleteCategory(id: string): Promise<CategoryResult<void>> {
    return dispatch(
      `/categories/${id}`,
      'DELETE',
      () => http.deleteCategory(id),
      () => mock.adminDeleteCategory(id),
    );
  },

  adminReorderCategories(
    parentId: string | null,
    orderedIds: string[],
  ): Promise<CategoryResult<Category[]>> {
    return dispatch(
      '/categories/reorder',
      'POST',
      () => http.reorderCategories(parentId, orderedIds),
      () => mock.adminReorderCategories(parentId, orderedIds),
    );
  },
};
