import type { CatalogLifecycleAction, Category, CategoryPayload } from '../types';
import * as http from './categories';

/**
 * HTTP transport for the categories slice.
 *
 * Reads go to `/catalog/categories` and writes to `/admin/catalog/categories`,
 * and a failing backend call is surfaced UNCHANGED. There is deliberately **no
 * fallback** (§6): an unreachable server must never silently present demo
 * categories as if they were real. A real API answer — including
 * `409 SLUG_TAKEN` — is surfaced unchanged, because that is data the UI must
 * react to.
 *
 * Realtime publishing is the server's job: every change is announced over
 * Reverb, so the facade must not echo it.
 */

export const categoriesTransport = {
  getCategories(): Promise<Category[]> {
    return http.fetchCategories();
  },

  adminCreateCategory(payload: CategoryPayload): Promise<Category> {
    return http.createCategory(payload);
  },

  adminUpdateCategory(id: string, payload: Partial<CategoryPayload>): Promise<Category> {
    return http.updateCategory(id, payload);
  },

  adminDeleteCategory(id: string): Promise<void> {
    return http.deleteCategory(id);
  },

  adminReorderCategories(parentId: string | null, orderedIds: string[]): Promise<Category[]> {
    return http.reorderCategories(parentId, orderedIds);
  },

  adminListCategories(archived = false): Promise<Category[]> {
    return http.adminListCategories(archived);
  },

  adminRestoreCategory(id: string): Promise<Category> {
    return http.adminRestoreCategory(id);
  },

  adminCategoryLifecycle(
    id: string,
    action: CatalogLifecycleAction,
    expectedVersion?: number,
  ): Promise<Category> {
    return http.adminCategoryLifecycle(id, action, expectedVersion);
  },

  adminPurgeCategory(id: string): Promise<void> {
    return http.adminPurgeCategory(id);
  },
};