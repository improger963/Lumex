import type { Category, CategoryPayload } from '../types';
import { request } from './client';

/**
 * Categories over the real backend contract.
 *
 * Public reads go to `GET /catalog/categories`, which answers `{ items: [...] }`
 * with the storefront's `Category` shape (string id, localized name, parentId,
 * order, version). Admin writes live under `/admin/catalog/categories` and are
 * RBAC-guarded server-side; error semantics stay identical (`SLUG_TAKEN`,
 * `MAX_DEPTH`, `CATEGORY_IN_USE`, `INVALID_PARENT`, `VERSION_CONFLICT`,
 * `NOT_FOUND`) so the UI branches keep working unchanged.
 */

const PUBLIC_BASE = '/catalog/categories';
const ADMIN_BASE = '/admin/catalog/categories';

type CategoryPage = { items: Category[] };

export function fetchCategories(): Promise<Category[]> {
  return request<CategoryPage>(PUBLIC_BASE, { anonymous: true }).then(
    (page) => page.items ?? [],
  );
}

export function createCategory(payload: CategoryPayload): Promise<Category> {
  return request<Category>(ADMIN_BASE, { method: 'POST', body: payload });
}

export function updateCategory(id: string, payload: Partial<CategoryPayload>): Promise<Category> {
  return request<Category>(`${ADMIN_BASE}/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export function deleteCategory(id: string): Promise<void> {
  return request<void>(`${ADMIN_BASE}/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/**
 * The reorder endpoint answers `{ ok: true }` — the ordered sibling list the
 * facade contract expects is re-read from the admin index immediately after, so
 * callers keep receiving real records instead of an acknowledgement.
 */
export async function reorderCategories(
  parentId: string | null,
  orderedIds: string[],
): Promise<Category[]> {
  await request<{ ok: boolean }>(`${ADMIN_BASE}/reorder`, {
    method: 'PUT',
    body: { parentId: parentId === null ? null : Number(parentId), orderedIds: orderedIds.map(Number) },
  });
  return fetchCategories();
}