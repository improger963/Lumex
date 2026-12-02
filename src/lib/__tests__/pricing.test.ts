import { describe, expect, it } from 'vitest';
import {
  computeCouponDiscount,
  computeDiscountedPrice,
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

  it('handles product discount stacking and scheduling windows cleanly', () => {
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
  });

  it('evaluates coupon discounts and enforces minSubtotal, expiry, and caps', () => {
    const now = Date.parse('2026-06-01T12:00:00.000Z');

    // Percent coupon meeting minSubtotal
    expect(
      computeCouponDiscount(
        { type: 'percent', value: 10, active: true, minSubtotal: 10000 },
        25000,
        now,
      ),
    ).toEqual({ valid: true, discount: 2500 });

    // Fixed coupon capped at subtotal
    expect(
      computeCouponDiscount(
        { type: 'fixed', value: 5000, active: true },
        3200,
        now,
      ),
    ).toEqual({ valid: true, discount: 3200 });

    // Drops below minSubtotal
    expect(
      computeCouponDiscount(
        { type: 'fixed', value: 5000, active: true, minSubtotal: 35000 },
        34990,
        now,
      ),
    ).toEqual({ valid: false, discount: 0, reason: 'min_subtotal' });

    // Expired coupon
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

    // Inactive coupon
    expect(
      computeCouponDiscount(
        { type: 'percent', value: 20, active: false },
        50000,
        now,
      ),
    ).toEqual({ valid: false, discount: 0, reason: 'invalid' });
  });
});
