import type { CatalogLifecycleAction, Category, CategoryPayload } from '../types';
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

/**
 * GET /admin/catalog/categories — the admin tree.
 *
 * Unlike the public read it answers unpublished, deactivated and (with
 * `archived`) soft-deleted nodes, because those rows still reserve their UNIQUE
 * slug: hiding them is what made every category conflict look unexplained
 * (BUG-001).
 */
export function adminListCategories(archived = false): Promise<Category[]> {
  return request<CategoryPage>(ADMIN_BASE, {
    query: archived ? { archived: true } : undefined,
  }).then((page) => page.items ?? []);
}

/** POST /admin/catalog/categories/{id}/restore — un-trash an archived node. */
export function adminRestoreCategory(id: string): Promise<Category> {
  return request<Category>(`${ADMIN_BASE}/${encodeURIComponent(id)}/restore`, { method: 'POST' });
}

/**
 * POST /admin/catalog/categories/{id}/lifecycle — explicit activate/deactivate/
 * publish/unpublish/archive (BUG-002). Archive is a reversible soft delete that never
 * orphans products; a visibility verb on an archived node answers 409 CATEGORY_ARCHIVED.
 */
export function adminCategoryLifecycle(
  id: string,
  action: CatalogLifecycleAction,
  expectedVersion?: number,
): Promise<Category> {
  return request<Category>(`${ADMIN_BASE}/${encodeURIComponent(id)}/lifecycle`, {
    method: 'POST',
    body: { action, expectedVersion },
  });
}

/**
 * POST /admin/catalog/categories/{id}/purge — permanently delete an UNUSED node,
 * freeing its slug. Blocked (409 CATEGORY_PURGE_BLOCKED) while products or child
 * categories still reference it.
 */
export function adminPurgeCategory(id: string): Promise<void> {
  return request<void>(`${ADMIN_BASE}/${encodeURIComponent(id)}/purge`, { method: 'POST' });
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
  return adminListCategories();
}