import type { Category, CategoryPayload } from '../types';
import { request } from './client';

/**
 * Categories over `/api/v1/categories`.
 *
 * The server returns the entity **unwrapped** (`Category`, not `{ data }`) and a
 * bare array for the collection, matching `client/src/services/mockApi.ts`. Error
 * semantics are identical too (`SLUG_TAKEN`, `MAX_DEPTH`, `CATEGORY_IN_USE`,
 * `INVALID_PARENT`, `VERSION_CONFLICT`, `NOT_FOUND`).
 */

const BASE = '/categories';

export function fetchCategories(): Promise<Category[]> {
  return request<Category[]>(BASE, { anonymous: true });
}

export function createCategory(payload: CategoryPayload): Promise<Category> {
  return request<Category>(BASE, { method: 'POST', body: payload });
}

export function updateCategory(id: string, payload: Partial<CategoryPayload>): Promise<Category> {
  return request<Category>(`${BASE}/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload });
}

export function deleteCategory(id: string): Promise<void> {
  return request<void>(`${BASE}/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function reorderCategories(
  parentId: string | null,
  orderedIds: string[],
): Promise<Category[]> {
  return request<Category[]>(`${BASE}/reorder`, {
    method: 'POST',
    body: { parentId, orderedIds },
  });
}
