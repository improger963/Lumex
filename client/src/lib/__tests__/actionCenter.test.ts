import { describe, expect, it } from 'vitest';
import {
  buildActionCenter,
  groupActionItems,
  summarizeActionCenter,
} from '../actionCenter';

describe('buildActionCenter', () => {
  it('keeps only positive counts, in priority order', () => {
    const items = buildActionCenter({
      unreadChats: 4,
      lateOrders: 2,
      lowStock: 7,
      newOrders: 0,
    });

    expect(items.map((item) => item.id)).toEqual(['lateOrders', 'lowStock', 'unreadChats']);
  });

  it('treats unmeasured signals as unknown, not as zero', () => {
    const unknown = buildActionCenter({});
    const measuredZero = buildActionCenter({ lateOrders: 0 });

    expect(unknown).toEqual([]);
    expect(measuredZero).toEqual([]);
  });

  it('ignores negatives, NaN and non-finite counts', () => {
    const items = buildActionCenter({
      lateOrders: -3,
      outOfStock: Number.NaN,
      pendingReturns: Number.POSITIVE_INFINITY,
      newOrders: 1,
    });

    expect(items.map((item) => item.id)).toEqual(['newOrders']);
  });

  it('floors fractional counts so a badge never shows a fraction', () => {
    const [item] = buildActionCenter({ lateOrders: 2.9 });

    expect(item.count).toBe(2);
  });

  it('carries the filtered destination and severity for each item', () => {
    const items = buildActionCenter({ lateOrders: 1, unreadChats: 1 });

    expect(items).toEqual([
      { id: 'lateOrders', severity: 'critical', count: 1, to: '/admin/orders?late=1' },
      { id: 'unreadChats', severity: 'info', count: 1, to: '/admin/communication?tab=chat&unread=1' },
    ]);
  });

  it('hides margin warnings from roles without cost price access', () => {
    const signals = { profitWarnings: 5, missingPrices: 3 };

    expect(buildActionCenter(signals).map((item) => item.id)).toEqual(['missingPrices']);
    expect(
      buildActionCenter(signals, { canViewCostPrice: true }).map((item) => item.id),
    ).toEqual(['missingPrices', 'profitWarnings']);
  });
});

describe('summarizeActionCenter', () => {
  it('sums open records but counts areas once', () => {
    const summary = summarizeActionCenter(
      buildActionCenter({ lateOrders: 2, newOrders: 3, unreadChats: 9 }),
    );

    expect(summary).toEqual({ total: 14, areas: 3, critical: 1, warning: 1, info: 1 });
  });

  it('reports an empty state as zero without dividing anything', () => {
    expect(summarizeActionCenter([])).toEqual({
      total: 0,
      areas: 0,
      critical: 0,
      warning: 0,
      info: 0,
    });
  });
});

describe('groupActionItems', () => {
  it('partitions items by severity while preserving order inside each group', () => {
    const groups = groupActionItems(
      buildActionCenter({ unreadChats: 1, lowStock: 2, lateOrders: 3, newOrders: 4 }),
    );

    expect(groups.critical.map((item) => item.id)).toEqual(['lateOrders']);
    expect(groups.warning.map((item) => item.id)).toEqual(['newOrders', 'lowStock']);
    expect(groups.info.map((item) => item.id)).toEqual(['unreadChats']);
  });
});
