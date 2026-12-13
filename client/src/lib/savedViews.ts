export type SavedView = {
  id: string;
  name: string;
  /** Query-string (without a leading `?`) captured when the view was saved. */
  query: string;
};

export const SAVED_VIEWS_MAX = 8;

const STORAGE_PREFIX = 'lumex_admin_saved_views_';

export function savedViewsStorageKey(scope: string): string {
  return `${STORAGE_PREFIX}${scope}`;
}

function isSavedView(value: unknown): value is SavedView {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<SavedView>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.name === 'string' &&
    typeof candidate.query === 'string'
  );
}

/**
 * Reads persisted views for `scope`. Any malformed payload is discarded so a
 * corrupted or hand-edited localStorage entry can never break the list screen.
 */
export function readSavedViews(scope: string): SavedView[] {
  if (typeof window === 'undefined') return [];
  let views: SavedView[] = [];
  try {
    const raw = window.localStorage.getItem(savedViewsStorageKey(scope));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    views = Array.isArray(parsed) ? parsed.filter(isSavedView) : [];
  } catch { /* Malformed current views must not prevent legacy recovery. */ }
  if (scope !== 'products') return views.slice(0, SAVED_VIEWS_MAX);
  try {
    const marker = 'lumex_admin_product_presets_migrated_v7';
    if (window.localStorage.getItem(marker)) return views;
    const legacy: unknown = JSON.parse(window.localStorage.getItem('lumex_admin_product_filter_presets_v1') ?? '[]');
    if (Array.isArray(legacy)) {
      for (const value of legacy) {
        if (!value || typeof value !== 'object') continue;
        const preset = value as Record<string, unknown>;
        if (typeof preset.id !== 'string' || typeof preset.name !== 'string') continue;
        const query = new URLSearchParams();
        for (const [from, to] of [['search', 'q'], ['categoryId', 'categoryId'], ['brandId', 'brandId'], ['status', 'status'], ['stock', 'stock']]) {
          const field = preset[from];
          if (typeof field === 'string' && field && field !== 'all') query.set(to, field);
        }
        const id = `legacy-${preset.id}`;
        if (!views.some((view) => view.id === id)) views.push({ id, name: preset.name, query: query.toString() });
      }
    }
    // Preserve every existing view and the old storage as a recovery copy.
    window.localStorage.setItem(savedViewsStorageKey(scope), JSON.stringify(views));
    window.localStorage.setItem(marker, '1');
    return views;
  } catch {
    return views;
  }
}

export function writeSavedViews(scope: string, views: SavedView[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      savedViewsStorageKey(scope),
      JSON.stringify(scope === 'products' ? views : views.slice(0, SAVED_VIEWS_MAX)),
    );
  } catch {
    // Storage full or blocked — the in-memory list stays usable.
  }
}

/**
 * Adds (or renames) a view. Saving the same query twice replaces the previous
 * name instead of producing a duplicate chip; the list is capped and newest
 * first so the most recent working set is always visible.
 */
export function upsertSavedView(
  views: readonly SavedView[],
  view: SavedView,
): SavedView[] {
  const withoutMatch = views.filter((item) => item.query !== view.query);
  return [view, ...withoutMatch].slice(0, Math.max(SAVED_VIEWS_MAX, views.length));
}

/** Stable comparison used to highlight the active chip. */
export function isActiveSavedView(view: SavedView, currentQuery: string): boolean {
  return view.query === currentQuery;
}
