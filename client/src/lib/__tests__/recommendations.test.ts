import { describe, expect, it } from 'vitest';
import {
  coPurchaseCounts,
  countUnitsSold,
  rankRelated,
  type RecommendationSubject,
} from '../recommendations';
import type { ProductSpec } from '../../services/types';

function spec(key: string, value: string): ProductSpec {
  return { key: { hy: key, ru: key }, value: { hy: value, ru: value } };
}

function subject(
  id: string,
  overrides: Partial<RecommendationSubject> = {},
): RecommendationSubject {
  return {
    id,
    categoryId: 'cat-1',
    brandId: 'brand-a',
    specs: [spec('Հզորություն', '800 Վտ'), spec('Քաշ', '2.5 կգ')],
    price: 50_000,
    ...overrides,
  };
}

describe('rankRelated', () => {
  it('never returns the product it is ranking against', () => {
    const target = subject('target');
    const ranked = rankRelated(target, [target, subject('other')], 4);
    expect(ranked.map((item) => item.id)).toEqual(['other']);
  });

  it('prefers a same-category match with shared spec values over an unrelated product', () => {
    const target = subject('target');
    const close = subject('close', { brandId: 'brand-b' });
    const unrelated = subject('unrelated', {
      categoryId: 'cat-9',
      brandId: 'brand-z',
      specs: [spec('Նյութ', 'պլաստիկ')],
      price: 900_000,
    });
    expect(rankRelated(target, [unrelated, close], 2).map((item) => item.id)).toEqual([
      'close',
      'unrelated',
    ]);
  });

  it('breaks ties on product id so the order is stable across renders', () => {
    const target = subject('target');
    const a = subject('a');
    const b = subject('b');
    expect(rankRelated(target, [b, a], 2).map((item) => item.id)).toEqual(['a', 'b']);
    expect(rankRelated(target, [a, b], 2).map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('honours the limit and tolerates a zero limit', () => {
    const target = subject('target');
    const candidates = [subject('a'), subject('b'), subject('c')];
    expect(rankRelated(target, candidates, 2)).toHaveLength(2);
    expect(rankRelated(target, candidates, 0)).toHaveLength(0);
  });

  it('ranks a same-brand candidate above an equally related product from another brand', () => {
    const target = subject('target');
    const sameBrand = subject('same-brand');
    const otherBrand = subject('other-brand', { brandId: 'brand-q' });
    expect(rankRelated(target, [otherBrand, sameBrand], 1).map((item) => item.id)).toEqual([
      'same-brand',
    ]);
  });
});

describe('coPurchaseCounts', () => {
  it('counts distinct orders once regardless of line quantity', () => {
    const counts = coPurchaseCounts(
      [
        { items: [{ productId: 'a', qty: 3 }, { productId: 'b', qty: 1 }] },
        { items: [{ productId: 'a', qty: 1 }, { productId: 'b', qty: 5 }] },
      ],
      'a',
    );
    expect(counts).toEqual([{ productId: 'b', orders: 2 }]);
  });

  it('ignores orders that do not contain the target product', () => {
    const counts = coPurchaseCounts(
      [{ items: [{ productId: 'b' }, { productId: 'c' }] }],
      'a',
    );
    expect(counts).toEqual([]);
  });

  it('sorts by order count then product id', () => {
    const counts = coPurchaseCounts(
      [
        { items: [{ productId: 'a' }, { productId: 'z' }] },
        { items: [{ productId: 'a' }, { productId: 'y' }, { productId: 'z' }] },
      ],
      'a',
    );
    expect(counts).toEqual([
      { productId: 'z', orders: 2 },
      { productId: 'y', orders: 1 },
    ]);
  });
});

describe('countUnitsSold', () => {
  it('sums quantities per product and treats a missing quantity as one', () => {
    const units = countUnitsSold([
      { items: [{ productId: 'a', qty: 2 }, { productId: 'a', qty: 1 }] },
      { items: [{ productId: 'b' }] },
    ]);
    expect(units).toEqual([
      { productId: 'a', units: 3 },
      { productId: 'b', units: 1 },
    ]);
  });

  it('returns an empty ranking when no order has sold anything', () => {
    expect(countUnitsSold([])).toEqual([]);
  });
});
