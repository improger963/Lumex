import { beforeEach, describe, expect, it } from 'vitest';
import {
  SAVED_VIEWS_MAX,
  isActiveSavedView,
  readSavedViews,
  savedViewsStorageKey,
  upsertSavedView,
  writeSavedViews,
  type SavedView,
} from '../savedViews';

function view(overrides: Partial<SavedView> = {}): SavedView {
  return { id: 'v1', name: 'New orders', query: 'status=new', ...overrides };
}

describe('saved views persistence', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('returns an empty list when nothing is stored', () => {
    expect(readSavedViews('orders')).toEqual([]);
  });

  it('round-trips views through localStorage', () => {
    const views = [view(), view({ id: 'v2', name: 'Late', query: 'late=1' })];
    writeSavedViews('orders', views);
    expect(readSavedViews('orders')).toEqual(views);
  });

  it('namespaces storage per scope so screens do not leak views', () => {
    writeSavedViews('orders', [view()]);
    expect(readSavedViews('products')).toEqual([]);
    expect(window.localStorage.getItem(savedViewsStorageKey('orders'))).toBeTruthy();
  });

  it('discards malformed entries instead of throwing', () => {
    window.localStorage.setItem(savedViewsStorageKey('orders'), '{"nope":true}');
    expect(readSavedViews('orders')).toEqual([]);

    window.localStorage.setItem(savedViewsStorageKey('orders'), 'not-json');
    expect(readSavedViews('orders')).toEqual([]);

    window.localStorage.setItem(
      savedViewsStorageKey('orders'),
      JSON.stringify([view(), { id: 1, name: null }, null, 'x']),
    );
    expect(readSavedViews('orders')).toEqual([view()]);
  });

  it('caps the persisted list at SAVED_VIEWS_MAX', () => {
    const many = Array.from({ length: SAVED_VIEWS_MAX + 5 }, (_, i) =>
      view({ id: `v${i}`, query: `q=${i}` }),
    );
    writeSavedViews('orders', many);
    expect(readSavedViews('orders')).toHaveLength(SAVED_VIEWS_MAX);
  });
});

describe('upsertSavedView', () => {
  it('prepends the newest view', () => {
    const next = upsertSavedView([view()], view({ id: 'v2', name: 'Late', query: 'late=1' }));
    expect(next.map((item) => item.id)).toEqual(['v2', 'v1']);
  });

  it('replaces an existing view that captures the same query', () => {
    const next = upsertSavedView(
      [view()],
      view({ id: 'v9', name: 'Renamed', query: 'status=new' }),
    );
    expect(next).toHaveLength(1);
    expect(next[0]).toMatchObject({ id: 'v9', name: 'Renamed' });
  });

  it('never exceeds the cap when saving more views', () => {
    let views: SavedView[] = [];
    for (let i = 0; i < SAVED_VIEWS_MAX + 3; i += 1) {
      views = upsertSavedView(views, view({ id: `v${i}`, query: `q=${i}` }));
    }
    expect(views).toHaveLength(SAVED_VIEWS_MAX);
    expect(views[0].query).toBe(`q=${SAVED_VIEWS_MAX + 2}`);
  });
});

describe('isActiveSavedView', () => {
  it('matches on the exact query string', () => {
    expect(isActiveSavedView(view(), 'status=new')).toBe(true);
    expect(isActiveSavedView(view(), 'status=new&page=2')).toBe(false);
  });
});
