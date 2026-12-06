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
  try {
    const raw = window.localStorage.getItem(savedViewsStorageKey(scope));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isSavedView).slice(0, SAVED_VIEWS_MAX);
  } catch {
    return [];
  }
}

export function writeSavedViews(scope: string, views: SavedView[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      savedViewsStorageKey(scope),
      JSON.stringify(views.slice(0, SAVED_VIEWS_MAX)),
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
  return [view, ...withoutMatch].slice(0, SAVED_VIEWS_MAX);
}

/** Stable comparison used to highlight the active chip. */
export function isActiveSavedView(view: SavedView, currentQuery: string): boolean {
  return view.query === currentQuery;
}
