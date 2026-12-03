import { describe, expect, it } from 'vitest';
import {
  calculateShippingCost,
  computeCouponDiscount,
  computeDiscountedPrice,
  computeFreeShippingProgress,
  computeIncludedVat,
  computeMargin,
  computeSellingPrice,
  resolveProductPricing,
} from '../pricing';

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
