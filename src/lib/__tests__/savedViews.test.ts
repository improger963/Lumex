import { beforeEach, describe, expect, it, vi } from 'vitest';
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

  it('migrates legacy product filters once without losing current views or the recovery copy', () => {
    const current = Array.from({ length: SAVED_VIEWS_MAX }, (_, i) =>
      view({ id: `current-${i}`, query: `q=${i}` }),
    );
    const legacyKey = 'lumex_admin_product_filter_presets_v1';
    const legacy = JSON.stringify([
      { id: 'old-1', name: 'Workshop', search: 'drill', categoryId: 'tools', brandId: 'brand-1', status: 'inactive', stock: 'low' },
      { id: 'old-2', name: 'All stock', search: '', categoryId: 'all', brandId: 'all', status: 'all', stock: 'all' },
      { id: null, name: 'Invalid' },
    ]);
    writeSavedViews('products', current);
    window.localStorage.setItem(legacyKey, legacy);

    const migrated = readSavedViews('products');
    expect(migrated).toHaveLength(SAVED_VIEWS_MAX + 2);
    expect(migrated.slice(0, SAVED_VIEWS_MAX)).toEqual(current);
    expect(migrated[SAVED_VIEWS_MAX]).toEqual({
      id: 'legacy-old-1', name: 'Workshop',
      query: 'q=drill&categoryId=tools&brandId=brand-1&status=inactive&stock=low',
    });
    expect(migrated[SAVED_VIEWS_MAX + 1].query).toBe('');
    expect(window.localStorage.getItem(legacyKey)).toBe(legacy);
    expect(readSavedViews('products')).toEqual(migrated);
    writeSavedViews('products', migrated);
    expect(readSavedViews('products')).toEqual(migrated);
  });

  it('keeps valid current product views when legacy JSON is malformed', () => {
    writeSavedViews('products', [view()]);
    window.localStorage.setItem('lumex_admin_product_filter_presets_v1', 'not-json');
    expect(readSavedViews('products')).toEqual([view()]);
    expect(window.localStorage.getItem('lumex_admin_product_presets_migrated_v7')).toBeNull();
  });

  it('recovers legacy product views when current JSON is malformed', () => {
    window.localStorage.setItem(savedViewsStorageKey('products'), 'not-json');
    window.localStorage.setItem('lumex_admin_product_filter_presets_v1', JSON.stringify([
      { id: 'old', name: 'Drafts', status: 'inactive' },
    ]));
    expect(readSavedViews('products')).toEqual([
      { id: 'legacy-old', name: 'Drafts', query: 'status=inactive' },
    ]);
  });

  it('keeps current and migrated product views usable when storage writes fail', () => {
    writeSavedViews('products', [view()]);
    window.localStorage.setItem('lumex_admin_product_filter_presets_v1', JSON.stringify([
      { id: 'old', name: 'Low stock', stock: 'low' },
    ]));
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage is full', 'QuotaExceededError');
    });
    try {
      expect(readSavedViews('products')).toEqual([
        view(), { id: 'legacy-old', name: 'Low stock', query: 'stock=low' },
      ]);
      expect(window.localStorage.getItem('lumex_admin_product_presets_migrated_v7')).toBeNull();
    } finally {
      setItem.mockRestore();
    }
    expect(readSavedViews('products')).toHaveLength(2);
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
