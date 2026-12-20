import { describe, expect, it } from 'vitest';
import {
  calculateShippingCost,
  computeCouponDiscount,
  computeDiscountedPrice,
  computeFreeShippingProgress,
  computeIncludedVat,
  computeMargin,
  computeSellingPrice,
  getDiscountStatus,
  resolveCatalogPricing,
  resolveProductPricing,
} from '../pricing';

describe('unified zone tariffs', () => {
  const settings = { regions: [{ id: 'custom', name: { hy: 'Գոտի', ru: 'Зона' }, enabled: true,
    shippingCost: 1777, freeAbove: 0 }], freeShippingThreshold: 50000 };
  it('does not treat zero zone threshold as an inherited global threshold', () => {
    expect(calculateShippingCost({ method: 'regions_courier', regionId: 'custom', subtotal: 200000, settings }))
      .toEqual({ cost: 1777, freeAbove: 0 });
  });
  it('uses the zone threshold exactly at the boundary', () => {
    const zones = { ...settings, regions: settings.regions.map((zone) => ({ ...zone, freeAbove: 75000 })) };
    expect(calculateShippingCost({ method: 'regions_courier', regionId: 'custom', subtotal: 74999, settings: zones }).cost).toBe(1777);
    expect(calculateShippingCost({ method: 'regions_courier', regionId: 'custom', subtotal: 75000, settings: zones }).cost).toBe(0);
  });
  it('never resurrects a deleted zone tariff from defaults', () => {
    expect(calculateShippingCost({ method: 'yerevan_courier', regionId: 'yerevan', subtotal: 1, settings: { regions: [] } }))
      .toEqual({ cost: 0, freeAbove: 0 });
  });
  it('preserves frozen legacy differences in client quotes', () => {
    const zones = { ...settings, regions: settings.regions.map((zone) => ({ ...zone,
      legacyTariffs: { yerevan_courier: { shippingCost: 2222, freeAbove: 30000 } } })) };
    expect(calculateShippingCost({ method: 'yerevan_courier', regionId: 'custom', subtotal: 10000, settings: zones }))
      .toEqual({ cost: 2222, freeAbove: 30000 });
  });
});

describe('pricing utilities', () => {
  it('computes selling price rounded to 10 AMD and profit margin', () => {
    const selling = computeSellingPrice(10000, 55);
    expect(selling).toBe(15500);
    const { margin, marginPercent } = computeMargin(15500, 10000);
    expect(margin).toBe(5500);
    expect(marginPercent).toBe(35.5);
  });

  it('handles product discount stacking, scheduling windows, and category/brand promo rules', () => {
    const now = Date.parse('2026-06-01T12:00:00.000Z');

    const activePercent = computeDiscountedPrice(
      20000,
      { type: 'percent', value: 15, active: true },
      now,
    );
    expect(activePercent).toMatchObject({
      price: 17000,
      isDiscountActive: true,
      discountPercent: 15,
      status: 'active',
    });

    const scheduled = resolveProductPricing(
      {
        price: 15000,
        originalPrice: 20000,
        discount: {
          type: 'percent',
          value: 25,
          active: true,
          startsAt: '2026-06-10T00:00:00.000Z',
        },
      },
      now,
    );
    expect(scheduled.price).toBe(20000);
    expect(scheduled.discountStatus).toBe('scheduled');
    expect(scheduled.discountPercent).toBe(0);

    const expired = resolveProductPricing(
      {
        price: 15000,
        originalPrice: 20000,
        discount: {
          type: 'fixed',
          value: 5000,
          active: true,
          endsAt: '2026-05-01T00:00:00.000Z',
        },
      },
      now,
    );
    expect(expired.price).toBe(20000);
    expect(expired.discountStatus).toBe('expired');

    const bestPromo = resolveProductPricing(
      {
        price: 20000,
        originalPrice: 20000,
        categoryId: 'cat-drills',
        brandId: 'brand-bosch',
        discount: { type: 'percent', value: 10, active: true },
      },
      now,
      [
        {
          id: 'r1',
          targetType: 'category',
          targetId: 'cat-drills',
          discount: { type: 'percent', value: 25, active: true },
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'r2',
          targetType: 'brand',
          targetId: 'brand-bosch',
          discount: { type: 'percent', value: 15, active: true },
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    );
    expect(bestPromo.price).toBe(15000);
    expect(bestPromo.discountPercent).toBe(25);
    expect(bestPromo.activePromoSource).toBe('category');
  });

  it('applies wholesale and vip tiers on top of product and promo pricing', () => {
    const now = Date.parse('2026-06-01T12:00:00.000Z');
    const plain = { price: 20000, originalPrice: 20000 };

    // Disabled tiers (percent 0 or undefined) leave the price unchanged.
    expect(
      resolveProductPricing(plain, now, [], { group: 'wholesale', wholesalePercent: 0, vipPercent: 10 }),
    ).toMatchObject({ price: 20000, discountPercent: 0 });
    expect(
      resolveProductPricing(plain, now, [], { group: 'wholesale' }),
    ).not.toHaveProperty('wholesaleApplied');

    // Wholesale 15% off base price: 20000 -> 17000, discountPercent 15.
    const wholesale = resolveProductPricing(plain, now, [], { group: 'wholesale', wholesalePercent: 15 });
    expect(wholesale.price).toBe(17000);
    expect(wholesale.discountPercent).toBe(15);
    expect(wholesale.wholesaleApplied).toEqual({ group: 'wholesale', percent: 15, baseBeforeTier: 20000, mode: 'percent' });

    // VIP 10% off: 20000 -> 18000.
    const vip = resolveProductPricing(plain, now, [], { group: 'vip', vipPercent: 10 });
    expect(vip.price).toBe(18000);
    expect(vip.wholesaleApplied?.group).toBe('vip');

    // Tier stacks on top of a product discount: originalPrice 20000 -> 10% off -> 18000 -> 15% tier -> 15300 (rounded to 10).
    const stacked = resolveProductPricing(
      { price: 18000, originalPrice: 20000, discount: { type: 'percent', value: 10, active: true } },
      now,
      [],
      { group: 'wholesale', wholesalePercent: 15 },
    );
    expect(stacked.price).toBe(15300);
    expect(stacked.wholesaleApplied?.baseBeforeTier).toBe(18000);
    expect(stacked.discountPercent).toBe(24);

    // Tier stacks on top of a category promo rule (25% off best).
    const promoTier = resolveProductPricing(
      {
        price: 20000,
        originalPrice: 20000,
        categoryId: 'cat-drills',
        discount: { type: 'percent', value: 10, active: true },
      },
      now,
      [
        {
          id: 'r1',
          targetType: 'category',
          targetId: 'cat-drills',
          discount: { type: 'percent', value: 25, active: true },
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      { group: 'wholesale', wholesalePercent: 20 },
    );
    expect(promoTier.price).toBe(12000);
    expect(promoTier.activePromoSource).toBe('category');
    expect(promoTier.wholesaleApplied?.baseBeforeTier).toBe(15000);

    // Out-of-range / non-integer percent is ignored.
    expect(
      resolveProductPricing(plain, now, [], { group: 'wholesale', wholesalePercent: 101 }).price,
    ).toBe(20000);
    expect(
      resolveProductPricing(plain, now, [], { group: 'wholesale', wholesalePercent: -5 }).price,
    ).toBe(20000);
    expect(
      resolveProductPricing(plain, now, [], { group: 'wholesale', wholesalePercent: 12.5 }).price,
    ).toBe(20000);
  });

  it('applies Run D override / volume / min-qty precedence for wholesale and vip groups', () => {
    const now = Date.parse('2026-06-01T12:00:00.000Z');
    const plain = { price: 20000, originalPrice: 20000 };

    // 1. Per-SKU absolute override beats the group percent.
    const overridden = resolveProductPricing(
      { ...plain, wholesalePrice: 15000 },
      now,
      [],
      { group: 'wholesale', wholesalePercent: 10 },
    );
    expect(overridden.price).toBe(15000);
    expect(overridden.wholesaleApplied).toEqual({
      group: 'wholesale',
      percent: 25,
      baseBeforeTier: 20000,
      mode: 'override',
    });

    // 2. An override at/above base, or non-integer, is ignored -> percent path.
    expect(
      resolveProductPricing({ ...plain, wholesalePrice: 20000 }, now, [], {
        group: 'wholesale',
        wholesalePercent: 10,
      }).price,
    ).toBe(18000);
    expect(
      resolveProductPricing({ ...plain, wholesalePrice: 15000.5 }, now, [], {
        group: 'wholesale',
        wholesalePercent: 10,
      }).price,
    ).toBe(18000);

    // 3. Volume tier beating the group percent (mode 'volume').
    const volume = resolveProductPricing(plain, now, [], {
      group: 'wholesale',
      wholesalePercent: 5,
      volumeTiers: [{ minQty: 5, percent: 12 }],
      qty: 6,
    });
    expect(volume.price).toBe(17600);
    expect(volume.wholesaleApplied).toEqual({
      group: 'wholesale',
      percent: 12,
      baseBeforeTier: 20000,
      mode: 'volume',
      minQty: 5,
    });

    // 4. Volume tier NOT applied at qty 1 -> group percent path, no minQty.
    const qtyOne = resolveProductPricing(plain, now, [], {
      group: 'wholesale',
      wholesalePercent: 5,
      volumeTiers: [{ minQty: 5, percent: 12 }],
      qty: 1,
    });
    expect(qtyOne.price).toBe(19000);
    expect(qtyOne.wholesaleApplied?.mode).toBe('percent');
    expect(qtyOne.wholesaleApplied).not.toHaveProperty('minQty');

    // 5. max(group, volume): the larger group percent wins -> mode 'percent'.
    const groupWins = resolveProductPricing(plain, now, [], {
      group: 'wholesale',
      wholesalePercent: 20,
      volumeTiers: [{ minQty: 5, percent: 10 }],
      qty: 10,
    });
    expect(groupWins.price).toBe(16000);
    expect(groupWins.wholesaleApplied?.mode).toBe('percent');
    expect(groupWins.wholesaleApplied?.percent).toBe(20);

    // 6. Override + volume: override still beats a generous volume step.
    const overrideVsVolume = resolveProductPricing(
      { ...plain, wholesalePrice: 14000 },
      now,
      [],
      {
        group: 'wholesale',
        wholesalePercent: 5,
        volumeTiers: [{ minQty: 5, percent: 20 }],
        qty: 10,
      },
    );
    expect(overrideVsVolume.price).toBe(14000);
    expect(overrideVsVolume.wholesaleApplied?.mode).toBe('override');

    // 7. Highest qualifying volume step wins across the ladder.
    const ladder = resolveProductPricing(plain, now, [], {
      group: 'wholesale',
      volumeTiers: [
        { minQty: 3, percent: 8 },
        { minQty: 10, percent: 15 },
        { minQty: 25, percent: 25 },
      ],
      qty: 12,
    });
    expect(ladder.price).toBe(17000);
    expect(ladder.wholesaleApplied).toMatchObject({
      mode: 'volume',
      percent: 15,
      minQty: 10,
    });

    // 8. A volume tier can apply with no group percent configured at all.
    const volumeOnly = resolveProductPricing(plain, now, [], {
      group: 'wholesale',
      volumeTiers: [{ minQty: 5, percent: 12 }],
      qty: 5,
    });
    expect(volumeOnly.price).toBe(17600);
    expect(volumeOnly.wholesaleApplied?.mode).toBe('volume');

    // 9. VIP group reads vipPrice (not wholesalePrice) for the override.
    const vipOverride = resolveProductPricing(
      { ...plain, wholesalePrice: 15000, vipPrice: 16000 },
      now,
      [],
      { group: 'vip', vipPercent: 5 },
    );
    expect(vipOverride.price).toBe(16000);
    expect(vipOverride.wholesaleApplied).toMatchObject({
      group: 'vip',
      mode: 'override',
      percent: 20,
    });

    // Guests / untagged (no group) never get override or volume pricing.
    expect(
      resolveProductPricing(
        { ...plain, wholesalePrice: 15000 },
        now,
        [],
        { volumeTiers: [{ minQty: 5, percent: 12 }], qty: 10 },
      ).price,
    ).toBe(20000);

    // NOTE: order-level 'mixed' mode is assembled in createOrder/computeQuote
    // by collecting the per-line modes; it is not a single resolveProductPricing
    // outcome and is covered by the manual order/checkout flows, not this unit.
  });

  it('evaluates coupon discounts and enforces minSubtotal, expiry, usageLimit, and perUserLimit', () => {
    const now = Date.parse('2026-06-01T12:00:00.000Z');

    expect(
      computeCouponDiscount(
        { type: 'percent', value: 10, active: true, minSubtotal: 10000 },
        25000,
        now,
      ),
    ).toEqual({ valid: true, discount: 2500 });

    expect(
      computeCouponDiscount(
        { type: 'fixed', value: 5000, active: true },
        3200,
        now,
      ),
    ).toEqual({ valid: true, discount: 3200 });

    expect(
      computeCouponDiscount(
        { type: 'fixed', value: 5000, active: true, minSubtotal: 35000 },
        34990,
        now,
      ),
    ).toEqual({ valid: false, discount: 0, reason: 'min_subtotal' });

    expect(
      computeCouponDiscount(
        { type: 'percent', value: 15, active: true, usageLimit: 10, usedCount: 10 },
        50000,
        now,
      ),
    ).toEqual({ valid: false, discount: 0, reason: 'usage_limit' });

    expect(
      computeCouponDiscount(
        { type: 'percent', value: 15, active: true, perUserLimit: 1, userUsedCount: 1 },
        50000,
        now,
      ),
    ).toEqual({ valid: false, discount: 0, reason: 'per_user_limit' });

    expect(
      computeCouponDiscount(
        {
          type: 'percent',
          value: 20,
          active: true,
          expiresAt: '2026-05-31T23:59:59.000Z',
        },
        50000,
        now,
      ),
    ).toEqual({ valid: false, discount: 0, reason: 'expired' });

    expect(
      computeCouponDiscount(
        { type: 'percent', value: 20, active: false },
        50000,
        now,
      ),
    ).toEqual({ valid: false, discount: 0, reason: 'invalid' });
  });

  it('computes shipping costs, free shipping threshold progress, and included VAT', () => {
    expect(
      calculateShippingCost({
        method: 'pickup',
        regionId: 'syunik',
        subtotal: 12000,
      }),
    ).toEqual({ cost: 0 });

    expect(
      calculateShippingCost({
        method: 'yerevan_courier',
        regionId: 'yerevan',
        subtotal: 30000,
      }).cost,
    ).toBe(1000);

    expect(
      calculateShippingCost({
        method: 'yerevan_courier',
        regionId: 'yerevan',
        subtotal: 55000,
      }).cost,
    ).toBe(0);

    expect(computeFreeShippingProgress(35000, 50000)).toEqual({
      threshold: 50000,
      remaining: 15000,
      percent: 70,
      qualified: false,
    });

    expect(computeIncludedVat(120000, 20)).toBe(20000);
  });
});

describe('resolveCatalogPricing (API-resolved display pricing)', () => {
  const now = Date.parse('2026-06-01T12:00:00.000Z');
  const promoSummary = {
    basePrice: 20000,
    effectivePrice: 15000,
    discountAmount: 5000,
    discountPercent: 25,
    source: 'category' as const,
    promotionId: 'rule-25',
    status: 'active' as const,
  };

  it('trusts the API-resolved promo price instead of re-applying the discount', () => {
    // Regression: the storefront used to re-run the engine over an already
    // discounted API price, which double-applied category/brand rules.
    const resolved = resolveCatalogPricing(
      { price: 15000, originalPrice: 20000, pricing: promoSummary },
      now,
    );
    expect(resolved.price).toBe(15000);
    expect(resolved.discountStatus).toBe('active');
    expect(resolved.discountPercent).toBe(25);
    expect(resolved.activePromoSource).toBe('category');
    expect(resolved.pricing.effectivePrice).toBe(15000);
    expect(resolved.pricing.discountAmount).toBe(5000);
  });

  it('re-evaluates the time window on the client (expiry and scheduling)', () => {
    const expired = resolveCatalogPricing(
      {
        price: 15000,
        originalPrice: 20000,
        pricing: { ...promoSummary, endsAt: '2026-05-01T00:00:00.000Z' },
      },
      now,
    );
    expect(expired.price).toBe(20000);
    expect(expired.discountStatus).toBe('expired');
    expect(expired.discountPercent).toBe(0);

    const scheduled = resolveCatalogPricing(
      {
        price: 15000,
        originalPrice: 20000,
        pricing: { ...promoSummary, startsAt: '2026-06-10T00:00:00.000Z' },
      },
      now,
    );
    expect(scheduled.price).toBe(20000);
    expect(scheduled.discountStatus).toBe('scheduled');
    expect(scheduled.activePromoSource).toBeUndefined();
  });

  it('ignores draft and archived promotions (inactive summary)', () => {
    const inactive = resolveCatalogPricing(
      {
        price: 20000,
        originalPrice: 20000,
        pricing: {
          ...promoSummary,
          effectivePrice: 20000,
          discountAmount: 0,
          discountPercent: 0,
          source: 'none',
          status: 'inactive',
        },
      },
      now,
    );
    expect(inactive.price).toBe(20000);
    expect(inactive.discountStatus).toBe('inactive');
    expect(inactive.activePromoSource).toBeUndefined();
  });

  it('applies only the wholesale tier on top of the resolved promo price', () => {
    const tiered = resolveCatalogPricing(
      { price: 15000, originalPrice: 20000, pricing: promoSummary },
      now,
      { group: 'wholesale', wholesalePercent: 20 },
    );
    expect(tiered.price).toBe(12000);
    expect(tiered.wholesaleApplied).toMatchObject({
      mode: 'percent',
      percent: 20,
      baseBeforeTier: 15000,
    });
    expect(tiered.activePromoSource).toBe('category');
    expect(tiered.discountPercent).toBe(40);
  });

  it('falls back to the API price for legacy responses without a summary', () => {
    const legacy = resolveCatalogPricing({ price: 18000, originalPrice: 20000 }, now);
    expect(legacy.price).toBe(18000);
    expect(legacy.discountStatus).toBe('active');
    expect(legacy.discountPercent).toBe(10);
    expect(legacy.pricing.basePrice).toBe(20000);
    expect(legacy.pricing.effectivePrice).toBe(18000);

    const plain = resolveCatalogPricing({ price: 20000, originalPrice: 20000 }, now);
    expect(plain.price).toBe(20000);
    expect(plain.discountStatus).toBeNull();
    expect(plain.pricing.source).toBe('none');
  });
});

describe('getDiscountStatus lifecycle flags', () => {
  const now = Date.parse('2026-06-01T12:00:00.000Z');

  it('treats draft and archived discounts as inactive regardless of the window', () => {
    expect(
      getDiscountStatus({ type: 'percent', value: 10, active: true, draft: true }, now),
    ).toBe('inactive');
    expect(
      getDiscountStatus({ type: 'percent', value: 10, active: true, archived: true }, now),
    ).toBe('inactive');
    expect(getDiscountStatus({ type: 'percent', value: 10, active: true }, now)).toBe('active');
  });
});
