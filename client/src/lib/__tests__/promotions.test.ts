import { describe, expect, it } from 'vitest';
import {
  analyzePromotionConflicts,
  buildPromotionRecords,
  lifecycleTab,
  nextPromotionDiscount,
  previewFinalPrice,
  previewPromotionRow,
  productBasePrice,
  productCampaignKey,
  promotionLifecycle,
  validatePromotionTerms,
} from '../promotions';
import type { AdminProduct, PromoRule, ProductDiscount } from '../../services/types';

function makeProduct(
  overrides: Partial<AdminProduct> & Pick<AdminProduct, 'id'>,
): AdminProduct {
  return {
    slug: overrides.id,
    name: { hy: `Ապրանք ${overrides.id}`, ru: `Товар ${overrides.id}` },
    description: { hy: '', ru: '' },
    cost: 10000,
    price: 20000,
    markupPercent: 100,
    originalPrice: 20000,
    categoryId: 'cat-1',
    brandId: 'brand-1',
    images: [],
    specs: [],
    stock: 10,
    sku: `SKU-${overrides.id}`,
    internalCode: 'LX-10000',
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    margin: 10000,
    marginPercent: 50,
    ...overrides,
  };
}

function makeRule(
  overrides: Partial<PromoRule> & Pick<PromoRule, 'id' | 'targetType' | 'targetId' | 'discount'>,
): PromoRule {
  return {
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function percent(value: number, extra: Partial<ProductDiscount> = {}): ProductDiscount {
  return { type: 'percent', value, active: true, ...extra };
}

describe('promotion lifecycle', () => {
  const now = Date.parse('2026-06-01T12:00:00.000Z');

  it('maps stored flags and the Asia/Yerevan window onto the table lifecycle', () => {
    expect(promotionLifecycle(percent(10), now)).toBe('active');
    expect(
      promotionLifecycle(percent(10, { startsAt: '2026-06-10T00:00:00.000Z' }), now),
    ).toBe('scheduled');
    expect(
      promotionLifecycle(percent(10, { endsAt: '2026-05-01T00:00:00.000Z' }), now),
    ).toBe('finished');
    expect(promotionLifecycle(percent(10, { active: false }), now)).toBe('paused');
    expect(
      promotionLifecycle(percent(10, { active: false, endsAt: '2026-05-01T00:00:00.000Z' }), now),
    ).toBe('finished');
    expect(promotionLifecycle(percent(10, { draft: true }), now)).toBe('draft');
    expect(promotionLifecycle(percent(10, { archived: true }), now)).toBe('archived');
  });

  it('places every lifecycle in exactly one table tab', () => {
    expect(lifecycleTab('active')).toBe('active');
    expect(lifecycleTab('paused')).toBe('active');
    expect(lifecycleTab('scheduled')).toBe('scheduled');
    expect(lifecycleTab('finished')).toBe('finished');
    expect(lifecycleTab('archived')).toBe('finished');
    expect(lifecycleTab('draft')).toBe('drafts');
  });
});

describe('promotion identity', () => {
  it('derives the base price from the stored original price', () => {
    expect(productBasePrice({ price: 15000, originalPrice: 20000 })).toBe(20000);
    expect(productBasePrice({ price: 20000 })).toBe(20000);
    // A stale original below the selling price never lowers the base.
    expect(productBasePrice({ price: 20000, originalPrice: 15000 })).toBe(20000);
  });

  it('groups products by campaign id, then legacy terms, then product id', () => {
    expect(productCampaignKey('p1', percent(10, { campaignId: 'summer' }))).toBe('summer');
    expect(
      productCampaignKey('p1', percent(10, { campaignId: 'summer' })),
    ).toBe(productCampaignKey('p2', percent(10, { campaignId: 'summer' })));

    const legacy = productCampaignKey(
      'p1',
      percent(10, { name: { hy: 'Ամառ', ru: 'Лето' }, startsAt: '2026-06-01T00:00:00.000Z' }),
    );
    expect(legacy.startsWith('legacy|')).toBe(true);
    expect(
      productCampaignKey('p1', percent(10, { name: { hy: 'Ամառ', ru: 'Лето' }, startsAt: '2026-06-01T00:00:00.000Z' })),
    ).toBe(legacy);

    expect(productCampaignKey('p9', percent(10))).toBe('product:p9');
  });
});

describe('promotion previews', () => {
  const now = Date.parse('2026-06-01T12:00:00.000Z');

  it('rounds the final price exactly like the pricing engine', () => {
    expect(previewFinalPrice(20000, 'percent', 15)).toEqual({
      finalPrice: 17000,
      discountPercent: 15,
      valid: true,
    });
    expect(previewFinalPrice(20000, 'fixed', 5000)).toEqual({
      finalPrice: 15000,
      discountPercent: 25,
      valid: true,
    });
    // 19990 * 0.875 = 17491.25 -> 17490, never a fractional AMD price.
    expect(previewFinalPrice(19990, 'percent', 12.5).finalPrice).toBe(17490);
  });

  it('never fakes a price for invalid terms', () => {
    expect(previewFinalPrice(0, 'percent', 10)).toEqual({
      finalPrice: 0,
      discountPercent: 0,
      valid: false,
    });
    expect(previewFinalPrice(20000, 'percent', 0)).toEqual({
      finalPrice: 20000,
      discountPercent: 0,
      valid: false,
    });
    expect(previewFinalPrice(20000, 'percent', 100)).toEqual({
      finalPrice: 20000,
      discountPercent: 0,
      valid: false,
    });
    expect(previewFinalPrice(20000, 'fixed', 20000)).toEqual({
      finalPrice: 20000,
      discountPercent: 0,
      valid: false,
    });
  });

  it('computes margin and below-cost flags for the admin preview row', () => {
    const row = previewPromotionRow(
      makeProduct({ id: 'p1', cost: 12000, price: 20000, originalPrice: 20000 }),
      percent(45),
      now,
    );
    expect(row.basePrice).toBe(20000);
    expect(row.finalPrice).toBe(11000);
    expect(row.discountPercent).toBe(45);
    expect(row.valid).toBe(true);
    expect(row.belowCost).toBe(true);
    expect(row.marginPercent).toBe(-9.1);

    const invalid = previewPromotionRow(
      makeProduct({ id: 'p2', cost: 0, price: 20000, originalPrice: 20000 }),
      { type: 'fixed', value: 25000 },
      now,
    );
    expect(invalid.valid).toBe(false);
    expect(invalid.finalPrice).toBe(20000);
    expect(invalid.discountPercent).toBe(0);
    expect(invalid.belowCost).toBe(false);
    expect(invalid.marginPercent).toBeUndefined();
  });
});

describe('promotion term validation', () => {
  it('rejects invalid values, windows, and fixed amounts above the base', () => {
    expect(validatePromotionTerms({ type: 'percent', value: 0 })).toBe('invalid_value');
    expect(validatePromotionTerms({ type: 'percent', value: -5 })).toBe('invalid_value');
    expect(validatePromotionTerms({ type: 'percent', value: 101 })).toBe('invalid_value');
    expect(validatePromotionTerms({ type: 'percent', value: 12.5 })).toBe('invalid_value');
    expect(validatePromotionTerms({ type: 'fixed', value: 15000, basePrice: 15000 })).toBe(
      'invalid_fixed',
    );
    expect(validatePromotionTerms({ type: 'percent', value: 10, startsAt: 'nope' })).toBe(
      'invalid_start',
    );
    expect(validatePromotionTerms({ type: 'percent', value: 10, endsAt: 'nope' })).toBe(
      'invalid_end',
    );
    expect(
      validatePromotionTerms({
        type: 'percent',
        value: 10,
        startsAt: '2026-06-10T00:00:00.000Z',
        endsAt: '2026-06-10T00:00:00.000Z',
      }),
    ).toBe('end_before_start');
  });

  it('accepts a valid percent or fixed campaign', () => {
    expect(validatePromotionTerms({ type: 'percent', value: 100 })).toBeNull();
    expect(validatePromotionTerms({ type: 'fixed', value: 5000, basePrice: 20000 })).toBeNull();
    expect(
      validatePromotionTerms({
        type: 'percent',
        value: 15,
        startsAt: '2026-06-01T00:00:00.000Z',
        endsAt: '2026-06-30T00:00:00.000Z',
      }),
    ).toBeNull();
  });
});

describe('promotion lifecycle actions', () => {
  const now = Date.parse('2026-06-01T12:00:00.000Z');

  it('flags draft/paused/archived terms without deleting them', () => {
    const draft = percent(10, { draft: true });
    expect(nextPromotionDiscount(draft, 'activate')).toMatchObject({
      value: 10,
      active: true,
      draft: false,
      archived: false,
    });

    expect(nextPromotionDiscount(percent(10), 'pause')).toMatchObject({ active: false });
    expect(
      nextPromotionDiscount(percent(10, { active: false, archived: true }), 'resume'),
    ).toMatchObject({ active: true, archived: false });

    const finished = nextPromotionDiscount(percent(10), 'finish', now);
    expect(finished.active).toBe(false);
    expect(finished.endsAt).toBe(new Date(now).toISOString());

    expect(nextPromotionDiscount(percent(10), 'archive')).toMatchObject({
      active: false,
      archived: true,
    });
    expect(
      nextPromotionDiscount(percent(10, { active: false, archived: true }), 'restore'),
    ).toMatchObject({ active: false, archived: false, draft: false });
  });
});

describe('central promotion records and conflicts', () => {
  const now = Date.parse('2026-06-01T12:00:00.000Z');

  it('folds product campaigns and category rules into one record list', () => {
    const products = [
      makeProduct({ id: 'p1', discount: percent(10, { campaignId: 'summer' }) }),
      makeProduct({ id: 'p2', discount: percent(10, { campaignId: 'summer' }) }),
      makeProduct({ id: 'p3' }),
    ];
    const rules = [
      makeRule({
        id: 'r1',
        targetType: 'category',
        targetId: 'cat-1',
        discount: percent(25),
      }),
    ];

    const { records, conflicts } = buildPromotionRecords({ products, rules, nowMs: now });
    expect(records).toHaveLength(2);

    const campaign = records.find((record) => record.id === 'summer');
    expect(campaign?.kind).toBe('product');
    expect(campaign?.productIds).toEqual(['p1', 'p2']);
    expect(campaign?.lifecycle).toBe('active');
    expect(campaign?.products.every((row) => row.finalPrice === 18000)).toBe(true);

    const rule = records.find((record) => record.id === 'r1');
    expect(rule?.kind).toBe('category');
    expect(rule?.targetId).toBe('cat-1');
    expect(rule?.productIds).toEqual(['p1', 'p2', 'p3']);
    expect(rule?.products.every((row) => row.finalPrice === 15000)).toBe(true);

    // The rule wins (lowest price) on every shared product; both promotions are
    // surfaced, so the administrator sees the overlap instead of a silent loss.
    expect(conflicts).toHaveLength(2);
    expect(conflicts.every((conflict) => conflict.winnerId === 'r1')).toBe(true);
    expect(campaign?.conflictCount).toBe(2);
    expect(rule?.conflictCount).toBe(2);
  });

  it('gives the product-level promotion the tie against a rule at the same price', () => {
    const products = [
      makeProduct({ id: 'p1', discount: percent(20, { campaignId: 'c1' }) }),
    ];
    const rules = [
      makeRule({
        id: 'r1',
        targetType: 'brand',
        targetId: 'brand-1',
        discount: percent(20),
      }),
    ];

    const { records, conflicts } = buildPromotionRecords({ products, rules, nowMs: now });
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].winnerId).toBe('c1');
    expect(conflicts[0].winnerPrice).toBe(16000);
    expect(conflicts[0].promotionIds.sort()).toEqual(['c1', 'r1']);
    expect(records.every((record) => record.conflictCount === 1)).toBe(true);
  });

  it('does not report overlaps for disjoint windows or non-live promotions', () => {
    const products = [
      makeProduct({
        id: 'p1',
        discount: percent(10, {
          campaignId: 'ended',
          endsAt: '2026-06-05T00:00:00.000Z',
        }),
      }),
    ];
    const rules = [
      makeRule({
        id: 'r1',
        targetType: 'category',
        targetId: 'cat-1',
        discount: percent(20, { startsAt: '2026-06-10T00:00:00.000Z' }),
      }),
    ];
    const disjoint = buildPromotionRecords({ products, rules, nowMs: now });
    expect(disjoint.conflicts).toHaveLength(0);

    const draftProducts = [
      makeProduct({ id: 'p1', discount: percent(10, { campaignId: 'draft', draft: true }) }),
    ];
    const draft = buildPromotionRecords({ products: draftProducts, rules, nowMs: now });
    expect(draft.conflicts).toHaveLength(0);
    expect(draft.records.find((record) => record.id === 'draft')?.lifecycle).toBe('draft');
  });

  it('skips invalid preview rows when detecting conflicts', () => {
    const products = [
      makeProduct({
        id: 'p1',
        price: 20000,
        originalPrice: 20000,
        discount: { type: 'fixed', value: 30000, active: true, campaignId: 'broken' },
      }),
    ];
    const rules = [
      makeRule({
        id: 'r1',
        targetType: 'category',
        targetId: 'cat-1',
        discount: percent(20),
      }),
    ];
    const { conflicts } = buildPromotionRecords({ products, rules, nowMs: now });
    expect(conflicts).toHaveLength(0);
  });

  it('counts conflicts from a standalone record list', () => {
    const products = [
      makeProduct({ id: 'p1', discount: percent(10, { campaignId: 'a' }) }),
    ];
    const rules = [
      makeRule({
        id: 'b',
        targetType: 'category',
        targetId: 'cat-1',
        discount: percent(15),
      }),
    ];
    const { records } = buildPromotionRecords({ products, rules, nowMs: now });
    const { conflicts, conflictCountById } = analyzePromotionConflicts(records);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].productId).toBe('p1');
    expect(conflicts[0].winnerId).toBe('b');
    expect(conflicts[0].winnerPrice).toBe(17000);
    expect(conflictCountById).toEqual({ a: 1, b: 1 });
  });
});
