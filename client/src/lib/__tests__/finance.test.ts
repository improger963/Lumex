import { describe, expect, it } from 'vitest';
import type { FinanceSettings, StoreSettings } from '../../services/types';
import {
  DEFAULT_FINANCE_SETTINGS,
  evaluatePriceWarning,
  normalizeFinanceSettings,
  resolveFinanceSettings,
} from '../finance';

/**
 * Phase 03 §6 — the finance library retired with the accounting console; the
 * catalog margin warnings are the one workflow that remains, and these tests
 * pin its two invariants: a partial settings record can never produce NaN
 * money, and a price that loses contribution is never reported as "ok".
 */

function makeSettings(overrides: Partial<StoreSettings> = {}): StoreSettings {
  return {
    storeName: { hy: 'LUMEX', ru: 'LUMEX' },
    tagline: { hy: '', ru: '' },
    contactPhone: '+37410554433',
    contactEmail: 'info@lumex.am',
    address: { hy: 'Երևան', ru: 'Ереван' },
    workingHours: { hy: '', ru: '' },
    regions: [],
    socialLinks: {},
    freeShippingThreshold: 50000,
    vatRate: 20,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  } as StoreSettings;
}

describe('normalizeFinanceSettings', () => {
  it('falls back to the defaults for an absent record', () => {
    const settings = normalizeFinanceSettings();
    expect(settings.vatRate).toBe(DEFAULT_FINANCE_SETTINGS.vatRate);
    expect(settings.shippingCostToUs).toEqual(DEFAULT_FINANCE_SETTINGS.shippingCostToUs);
    expect(settings.paymentFeePercent).toEqual(DEFAULT_FINANCE_SETTINGS.paymentFeePercent);
  });

  it('honours the legacy vatRate when the record carries none', () => {
    expect(normalizeFinanceSettings(undefined, 10).vatRate).toBe(10);
    expect(normalizeFinanceSettings({ vatRate: 25 }, 10).vatRate).toBe(25);
  });

  it('clamps hostile values instead of producing NaN money', () => {
    const settings = normalizeFinanceSettings({
      vatRate: Number.NaN,
      packagingCostPerOrder: -500,
      targetMarginPercent: 500,
      fixedMonthlyCosts: [
        { id: 'rent', name: { hy: 'delays', ru: 'Аренда' }, amount: -10 },
        { name: { hy: '', ru: '' }, amount: 5 } as never,
      ],
    });
    expect(settings.vatRate).toBe(DEFAULT_FINANCE_SETTINGS.vatRate);
    expect(settings.packagingCostPerOrder).toBe(0);
    expect(settings.targetMarginPercent).toBe(100);
    // Rows without an id drop; negative amounts clamp to zero.
    expect(settings.fixedMonthlyCosts).toHaveLength(1);
    expect(settings.fixedMonthlyCosts[0]?.amount).toBe(0);
  });

  it('keeps only the tax modes the settings surface understands', () => {
    expect(normalizeFinanceSettings({ taxMode: 'turnover' as FinanceSettings['taxMode'] }).taxMode).toBe('turnover');
    expect(normalizeFinanceSettings({ taxMode: 'shadow' as FinanceSettings['taxMode'] }).taxMode).toBe('vat');
  });
});

describe('resolveFinanceSettings', () => {
  it('reads through store settings and never throws on absent data', () => {
    expect(resolveFinanceSettings(null).vatRate).toBe(20);
    expect(resolveFinanceSettings(makeSettings({ vatRate: 15 })).vatRate).toBe(15);
    expect(resolveFinanceSettings(makeSettings({ finance: { vatRate: 22 } as FinanceSettings })).vatRate).toBe(22);
  });
});

describe('evaluatePriceWarning', () => {
  const finance = DEFAULT_FINANCE_SETTINGS;

  it('flags a loss-making price after typical costs', () => {
    const warning = evaluatePriceWarning({ price: 1000, cost: 2500, finance });
    expect(warning.level).toBe('loss');
    expect(warning.netContribution).toBeLessThanOrEqual(0);
  });

  it('flags a thin margin below the owner minimum', () => {
    // Contribution survives the typical costs but stays under the 10 % floor.
    const warning = evaluatePriceWarning({ price: 10_000, cost: 8_500, finance });
    expect(warning.level).toBe('low');
    expect(warning.netMarginPercent).toBeLessThan(finance.minProductMarginPercent);
  });

  it('accepts a healthy margin and reports the gross profit', () => {
    const warning = evaluatePriceWarning({ price: 20_000, cost: 8_000, finance });
    expect(warning.level).toBe('ok');
    expect(warning.grossProfit).toBe(12_000);
    expect(warning.typicalShipping).toBe(finance.shippingCostToUs.yerevan_courier);
  });

  it('applies the payment brokerage of the selected method', () => {
    const feeFree = evaluatePriceWarning({ price: 20_000, cost: 8_000, finance });
    const withFee = evaluatePriceWarning({
      price: 20_000,
      cost: 8_000,
      finance,
      paymentMethod: 'idram',
    });
    expect(withFee.typicalFee).toBe(Math.round((20_000 * 1.5) / 100));
    expect(withFee.netContribution).toBeLessThan(feeFree.netContribution);
  });
});
