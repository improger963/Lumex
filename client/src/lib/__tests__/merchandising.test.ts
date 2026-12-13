import { describe, expect, it } from 'vitest';
import {
  MERCHANDISING_SOURCES,
  merchandisingSourceFor,
  planRail,
  type MerchandisingSource,
} from '../merchandising';
import type { ProductRailBlock } from '../../services/types';

function rail(
  source: ProductRailBlock['source'],
  overrides: Partial<ProductRailBlock> = {},
): ProductRailBlock {
  return {
    id: `rail-${source}`,
    kind: 'productRail',
    enabled: true,
    order: 0,
    title: { hy: 'Վերնագիր', ru: 'Заголовок' },
    source,
    ...overrides,
  };
}

describe('merchandisingSourceFor', () => {
  it('maps the CMS vocabulary onto the engine vocabulary', () => {
    expect(merchandisingSourceFor(rail('manual'))).toBe('curated');
    expect(merchandisingSourceFor(rail('popular'))).toBe('bestsellers');
    expect(merchandisingSourceFor(rail('discounted'))).toBe('discounted');
    expect(merchandisingSourceFor(rail('new'))).toBe('new');
  });
});

describe('MERCHANDISING_SOURCES claims', () => {
  it('only backs the best-seller source with an observed claim', () => {
    const observed = (Object.keys(MERCHANDISING_SOURCES) as MerchandisingSource[]).filter(
      (source) => MERCHANDISING_SOURCES[source].claim === 'observed',
    );
    expect(observed).toEqual(['bestsellers']);
  });

  it('marks a curated rail as editorial, never popularity', () => {
    expect(MERCHANDISING_SOURCES.curated.claim).toBe('editorial');
    expect(MERCHANDISING_SOURCES.curated.badgeKey).not.toBeNull();
  });
});

describe('planRail', () => {
  it('hides a best-seller rail when no verified sales exist', () => {
    const plan = planRail(rail('popular'), { hasObservedSales: false });
    expect(plan.hide).toBe(true);
    expect(plan.titleOverridden).toBe(true);
  });

  it('keeps a best-seller rail when sales back it', () => {
    const plan = planRail(rail('popular'), { hasObservedSales: true });
    expect(plan.hide).toBe(false);
    expect(plan.titleOverridden).toBe(false);
    expect(plan.claim).toBe('observed');
    expect(plan.badgeKey).not.toBeNull();
    // Popularity is a feed, not a product query: the label must not fall back
    // to a discount sort.
    expect(plan.params).toBeNull();
  });

  it('does not hide a best-seller rail before the feed is known', () => {
    expect(planRail(rail('popular')).hide).toBe(false);
  });

  it('turns the discount rail into a discount query, not a popularity one', () => {
    const plan = planRail(rail('discounted'));
    expect(plan.claim).toBe('descriptive');
    expect(plan.params).toMatchObject({ sort: 'featured', discounted: true });
    expect(plan.href).toBe('/catalog?discounted=true');
  });

  it('orders the new rail by arrival date', () => {
    const plan = planRail(rail('new'));
    expect(plan.claim).toBe('descriptive');
    expect(plan.params).toMatchObject({ sort: 'new' });
    expect(plan.href).toBe('/catalog?sort=new');
  });

  it('exposes curated ids verbatim and hides an empty curated rail', () => {
    const filled = planRail(rail('manual', { productIds: ['p1', 'p2'] }));
    expect(filled.ids).toEqual(['p1', 'p2']);
    expect(filled.params).toBeNull();
    expect(filled.claim).toBe('editorial');
    expect(filled.hide).toBe(false);

    expect(planRail(rail('manual', { productIds: [] })).hide).toBe(true);
    expect(planRail(rail('manual')).hide).toBe(true);
  });
});
