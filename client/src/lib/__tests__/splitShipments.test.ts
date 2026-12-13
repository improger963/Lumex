import { describe, expect, it } from 'vitest';
import { cartHasSplitShipments, deliveryEstimateSignature } from '../delivery';
import type { DeliveryEstimate } from '../../services/types';

const line = (minDate: string, maxDate: string, available = true) => ({
  available,
  signature: `${minDate}|${maxDate}`,
});

describe('cartHasSplitShipments', () => {
  it('stays silent while the admin switch is off', () => {
    expect(
      cartHasSplitShipments(false, [line('a', 'b'), line('c', 'd')]),
    ).toBe(false);
    expect(
      cartHasSplitShipments(undefined, [line('a', 'b'), line('c', 'd')]),
    ).toBe(false);
  });

  it('stays silent when every purchasable line shares one promise', () => {
    expect(
      cartHasSplitShipments(true, [line('a', 'b'), line('a', 'b'), line('a', 'b')]),
    ).toBe(false);
  });

  it('reports split delivery when promises differ', () => {
    expect(
      cartHasSplitShipments(true, [line('a', 'b'), line('c', 'd')]),
    ).toBe(true);
  });

  it('ignores lines that cannot ship yet', () => {
    expect(
      cartHasSplitShipments(true, [line('a', 'b'), line('c', 'd', false)]),
    ).toBe(false);
  });

  it('deduplicates identical signatures', () => {
    expect(
      cartHasSplitShipments(true, [line('a', 'b'), line('a', 'b'), line('x', 'y')]),
    ).toBe(true);
  });
});

describe('deliveryEstimateSignature', () => {
  const estimate: DeliveryEstimate = {
    minDate: '2026-01-05',
    maxDate: '2026-01-07',
    minDays: 1,
    maxDays: 3,
    mode: 'in_stock',
    methodId: 'yerevan_courier',
    available: true,
    cutoffPassed: false,
    labelKey: 'delivery.range',
    labelParams: {},
  };

  it('is stable for identical promises', () => {
    expect(deliveryEstimateSignature(estimate)).toBe(
      deliveryEstimateSignature({ ...estimate }),
    );
  });

  it('changes when availability or the window changes', () => {
    expect(deliveryEstimateSignature({ ...estimate, available: false })).not.toBe(
      deliveryEstimateSignature(estimate),
    );
    expect(deliveryEstimateSignature({ ...estimate, maxDate: '2026-01-09' })).not.toBe(
      deliveryEstimateSignature(estimate),
    );
  });

  it('returns an empty signature for a missing estimate', () => {
    expect(deliveryEstimateSignature(null)).toBe('');
  });
});
