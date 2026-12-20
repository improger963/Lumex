import { describe, expect, it } from 'vitest';
import { resources } from '../i18n';
import type {
  DeliveryEstimate,
  DeliveryMode,
  DeliveryProductInput,
  DeliverySettings,
  Locale,
  ShippingMethodConfig,
  StoreSettings,
} from '../../services/types';
import {
  addDaysToKey,
  addWorkingDays,
  deliveryBucket,
  diffDaysKeys,
  estimateCartDelivery,
  estimateDelivery,
  estimateForRegion,
  formatCountdownParts,
  formatDeliveryDate,
  formatDeliveryLabel,
  formatDeliveryRangeLabel,
  formatPromisedLabel,
  formatPromiseRangeNeutral,
  getCutoffCountdown,
  getDefaultDeliverySettings,
  getNextCutoffRefreshDelayMs,
  getStoreClock,
  getStoreDateKey,
  isPickupReadyToday,
  isPromiseAtRisk,
  isPromiseOverdue,
  isValidDateKey,
  matchesDeliverySpeed,
  parseTimeToMinutes,
  resolveDeliverySettings,
  resolveMethodForRegion,
  resolveShippingMethodConfig,
} from '../delivery';

describe('unified delivery zones (BUG-013)', () => {
  const settings: Partial<StoreSettings> = {
    shippingMethods: [{ id: 'regions_courier', enabled: false, cost: 9999, freeAbove: 99999,
      eta: { hy: 'old', ru: 'old' }, transitDays: { min: 7, max: 8 } },
      { id: 'pickup', enabled: true, cost: 0, eta: { hy: '', ru: '' } }],
    regions: [{ id: 'custom', name: { hy: 'Գոտի', ru: 'Зона' }, enabled: true,
      shippingCost: 1777, freeAbove: 0, transitDays: { min: 2, max: 3 },
      description: { hy: '2–3 աշխ. օր', ru: '2–3 раб. дн.' } }],
  };

  it('uses zone money, availability, localized descriptions and timeframe over legacy methods', () => {
    expect(resolveShippingMethodConfig('regions_courier', settings, 'custom')).toMatchObject({
      cost: 1777, freeAbove: 0, enabled: true, transitDays: { min: 2, max: 3 },
      eta: { hy: '2–3 աշխ. օր', ru: '2–3 раб. дн.' },
    });
    const estimate = estimateDelivery({ stock: 5 }, 1, 'regions_courier', 'custom', new Date('2026-10-05T06:00:00Z'), settings);
    expect(estimate).toMatchObject({ available: true, minDays: 2, maxDays: 3 });
  });

  it('makes removed and disabled zones unavailable while pickup stays independent', () => {
    expect(resolveShippingMethodConfig('regions_courier', { ...settings, regions: [] }, 'custom').enabled).toBe(false);
    const disabled = { ...settings, regions: settings.regions!.map((zone) => ({ ...zone, enabled: false })) };
    expect(resolveShippingMethodConfig('regions_courier', disabled, 'custom').enabled).toBe(false);
    expect(resolveShippingMethodConfig('pickup', disabled, 'custom')).toMatchObject({ enabled: true, cost: 0 });
  });

  it('keeps inherited cross-method tariffs until the owner explicitly replaces them', () => {
    const legacy = { ...settings, regions: settings.regions!.map((zone) => ({ ...zone,
      legacyTariffs: { regions_courier: { shippingCost: 2345, freeAbove: 42000 } } })) };
    expect(resolveShippingMethodConfig('regions_courier', legacy, 'custom')).toMatchObject({ cost: 2345, freeAbove: 42000 });
  });
});

// ---------------------------------------------------------------------------
// Fixtures. Asia/Yerevan is UTC+4 all year (no DST), so UTC instants map to a
// single unambiguous store wall clock. 2026-10-05 is a Monday.
// ---------------------------------------------------------------------------

const at = (iso: string) => new Date(iso);
const MON_10 = at('2026-10-05T06:00:00.000Z'); // Mon 10:00 in Yerevan
const MON_16_45 = at('2026-10-05T12:45:00.000Z'); // Mon 16:45
const MON_18 = at('2026-10-05T14:00:00.000Z'); // Mon 18:00 — past the 17:00 cutoff
const SUN_10 = at('2026-10-11T06:00:00.000Z'); // Sun 10:00

function storeSettings(overrides: Partial<DeliverySettings> = {}): Partial<StoreSettings> {
  return { delivery: { ...getDefaultDeliverySettings(), ...overrides } };
}

function methodConfig(overrides: Partial<ShippingMethodConfig> = {}): ShippingMethodConfig {
  return {
    id: 'yerevan_courier',
    enabled: true,
    cost: 1000,
    eta: { hy: '', ru: '' },
    transitDays: { min: 0, max: 1 },
    ...overrides,
  };
}

const YEREVAN = methodConfig();
const REGIONS = methodConfig({ id: 'regions_courier', transitDays: { min: 1, max: 3 } });
const PICKUP = methodConfig({ id: 'pickup', transitDays: { min: 0, max: 0 } });

const IN_STOCK: DeliveryProductInput = {
  stock: 5,
  availabilityType: 'in_stock',
  pickupReady: true,
};

function onOrder(lead: { min: number; max: number } = { min: 5, max: 7 }): DeliveryProductInput {
  return { stock: 0, availabilityType: 'on_order', leadTimeDays: lead };
}

/** Hand-built estimate for label/filter tests (no calendar arithmetic). */
function fakeEstimate(overrides: Partial<DeliveryEstimate> = {}): DeliveryEstimate {
  return {
    minDate: '2026-10-12',
    maxDate: '2026-10-12',
    minDays: 0,
    maxDays: 0,
    mode: 'in_stock',
    methodId: 'yerevan_courier',
    available: true,
    cutoffPassed: false,
    labelKey: 'delivery.label.today',
    labelParams: {},
    ...overrides,
  };
}

/** Real hy/ru copy from the i18n catalog, with i18next-style interpolation. */
function translateFor(lang: Locale) {
  const bundle = resources[lang].translation as unknown as Record<string, unknown>;
  return (key: string, params: Record<string, string | number> = {}): string => {
    let node: unknown = bundle;
    for (const part of key.split('.')) {
      node =
        typeof node === 'object' && node !== null
          ? (node as Record<string, unknown>)[part]
          : undefined;
    }
    if (typeof node !== 'string') return key;
    return node.replace(/\{\{(\w+)\}\}/g, (_match, name: string) =>
      String(params[name] ?? ''),
    );
  };
}

const hyT = translateFor('hy');
const ruT = translateFor('ru');

// ---------------------------------------------------------------------------

describe('estimateDelivery — in stock', () => {
  it('promises today-to-tomorrow before the cutoff', () => {
    const estimate = estimateDelivery(IN_STOCK, 1, YEREVAN, null, MON_10, storeSettings());

    expect(estimate).toMatchObject({
      mode: 'in_stock',
      available: true,
      cutoffPassed: false,
      minDate: '2026-10-05',
      maxDate: '2026-10-06',
      minDays: 0,
      maxDays: 1,
      labelKey: 'delivery.label.todayOrTomorrow',
    });
  });

  it('starts from the next working day when the cutoff has passed', () => {
    const estimate = estimateDelivery(IN_STOCK, 1, YEREVAN, null, MON_18, storeSettings());

    expect(estimate).toMatchObject({
      mode: 'in_stock',
      cutoffPassed: true,
      minDate: '2026-10-06',
      maxDate: '2026-10-07',
      minDays: 1,
      maxDays: 2,
      labelKey: 'delivery.label.daysRange',
    });
    expect(estimate.labelParams).toEqual({ min: 1, max: 2 });
  });

  it('honours the configured transit window instead of the built-in default', () => {
    // Callers that pass a method id (catalog filter, API sort) must still see
    // the transit days an admin configured in Settings.
    const settings = storeSettings();
    settings.shippingMethods = [
      methodConfig({ id: 'yerevan_courier', transitDays: { min: 1, max: 2 } }),
    ];

    const estimate = estimateDelivery(IN_STOCK, 1, 'yerevan_courier', null, MON_10, settings);

    expect(estimate.minDays).toBe(1);
    expect(estimate.maxDays).toBe(2);
  });
});

describe('estimateDelivery — on order', () => {
  it('adds the supplier lead time to handling and transit', () => {
    const estimate = estimateDelivery(onOrder(), 1, YEREVAN, null, MON_10, storeSettings());

    // 5..7 working days (Sat counts as a working day, Sun does not) + 0..1 transit.
    expect(estimate).toMatchObject({
      mode: 'on_order',
      available: true,
      minDate: '2026-10-10',
      maxDate: '2026-10-14',
      minDays: 5,
      maxDays: 9,
      labelKey: 'delivery.label.daysRange',
    });
  });

  it('uses the default supplier lead time when the product has none', () => {
    const estimate = estimateDelivery(
      { stock: 0, availabilityType: 'on_order' },
      1,
      YEREVAN,
      null,
      MON_10,
      storeSettings(),
    );

    expect(estimate).toMatchObject({ minDays: 5, maxDays: 9, mode: 'on_order' });
  });

  it('falls back to the lead time when the quantity exceeds stock', () => {
    const product: DeliveryProductInput = {
      stock: 1,
      availabilityType: 'in_stock',
      leadTimeDays: { min: 3, max: 3 },
    };

    const within = estimateDelivery(product, 1, YEREVAN, null, MON_10, storeSettings());
    expect(within.mode).toBe('in_stock');
    expect(within.maxDays).toBe(1);

    const above = estimateDelivery(product, 2, YEREVAN, null, MON_10, storeSettings());
    expect(above.mode).toBe('on_order');
    expect(above).toMatchObject({
      minDate: '2026-10-08',
      maxDate: '2026-10-09',
      minDays: 3,
      maxDays: 4,
    });
  });

  it('blocks the promise when on-order sales are disabled', () => {
    const estimate = estimateDelivery(
      { stock: 0, availabilityType: 'out_of_stock' },
      1,
      YEREVAN,
      null,
      MON_10,
      storeSettings({ allowOnOrderPurchases: false }),
    );

    expect(estimate.available).toBe(false);
    expect(estimate.labelKey).toBe('delivery.label.notAvailable');
  });

  it('never promises discontinued products', () => {
    const estimate = estimateDelivery(
      { stock: 0, availabilityType: 'discontinued' },
      1,
      YEREVAN,
      null,
      MON_10,
      storeSettings({ allowOnOrderPurchases: true }),
    );

    expect(estimate).toMatchObject({
      mode: 'discontinued',
      available: false,
      labelKey: 'delivery.label.notAvailable',
    });
  });
});

describe('estimateDelivery — pickup', () => {
  it('uses handling only and stays same-day when the item is ready', () => {
    const estimate = estimateDelivery(IN_STOCK, 1, PICKUP, null, MON_10, storeSettings());

    expect(estimate).toMatchObject({
      mode: 'pickup',
      methodId: 'pickup',
      available: true,
      minDays: 0,
      maxDays: 0,
      labelKey: 'delivery.label.today',
    });
    expect(isPickupReadyToday(IN_STOCK, MON_10, storeSettings())).toBe(true);
  });

  it('reports the pickup-ready delay configured in the delivery block', () => {
    // BUG-013: the pickup-ready window lives only in the delivery schedule
    // block — the per-method mirror was removed as a redundant field.
    const estimate = estimateDelivery(
      IN_STOCK,
      1,
      PICKUP,
      null,
      MON_10,
      storeSettings({ pickupReadyDays: { min: 1, max: 1 } }),
    );

    expect(estimate).toMatchObject({ mode: 'pickup', maxDays: 1, labelKey: 'delivery.label.tomorrow' });
    expect(isPickupReadyToday(IN_STOCK, MON_10, storeSettings({ pickupReadyDays: { min: 1, max: 1 } }))).toBe(
      false,
    );
  });

  it('respects a product that is not pickup-ready', () => {
    expect(
      isPickupReadyToday({ ...IN_STOCK, pickupReady: false }, MON_10, storeSettings()),
    ).toBe(false);
  });
});

describe('estimateDelivery — regions', () => {
  it('uses the regional transit window', () => {
    const estimate = estimateDelivery(IN_STOCK, 1, REGIONS, 'armavir', MON_10, storeSettings());

    expect(estimate).toMatchObject({
      methodId: 'regions_courier',
      minDays: 1,
      maxDays: 3,
      labelKey: 'delivery.label.daysRange',
    });
  });

  it('applies the per-region transit override from settings', () => {
    const settings = storeSettings();
    settings.shippingMethods = [
      methodConfig({
        id: 'regions_courier',
        transitDays: { min: 1, max: 3 },
        regionTransitDays: { armavir: { min: 2, max: 5 } },
      }),
    ];

    const estimate = estimateForRegion(IN_STOCK, 1, 'armavir', MON_10, settings);
    expect(estimate).toMatchObject({ minDays: 2, maxDays: 5 });

    const yerevan = estimateForRegion(IN_STOCK, 1, 'yerevan', MON_10, settings);
    expect(yerevan.methodId).toBe('yerevan_courier');
  });

  it('detects Yerevan in hy/ru/en spellings', () => {
    expect(resolveMethodForRegion(undefined)).toBe('yerevan_courier');
    expect(resolveMethodForRegion('')).toBe('yerevan_courier');
    expect(resolveMethodForRegion('yerevan')).toBe('yerevan_courier');
    expect(resolveMethodForRegion('Երևան')).toBe('yerevan_courier');
    expect(resolveMethodForRegion('Ереван')).toBe('yerevan_courier');
    expect(resolveMethodForRegion('armavir')).toBe('regions_courier');
    expect(resolveMethodForRegion('Գյումրի')).toBe('regions_courier');
  });
});

describe('estimateDelivery — calendar rules', () => {
  it('skips Sunday when counting days', () => {
    const estimate = estimateDelivery(IN_STOCK, 1, YEREVAN, null, SUN_10, storeSettings());

    expect(estimate).toMatchObject({
      minDate: '2026-10-12',
      maxDate: '2026-10-13',
      minDays: 1,
      maxDays: 2,
    });
  });

  it('skips holidays declared in settings', () => {
    const settings = storeSettings({ holidays: ['2026-10-06'] });
    const estimate = estimateDelivery(IN_STOCK, 1, YEREVAN, null, MON_10, settings);

    expect(estimate).toMatchObject({ minDate: '2026-10-05', maxDate: '2026-10-07', maxDays: 2 });
  });

  it('skips a holiday that falls on the day after the cutoff', () => {
    const settings = storeSettings({ holidays: ['2026-10-06'] });
    const estimate = estimateDelivery(IN_STOCK, 1, YEREVAN, null, MON_18, settings);

    expect(estimate).toMatchObject({ minDate: '2026-10-07', maxDate: '2026-10-08', minDays: 2 });
  });

  it('ignores non-working days configured in settings', () => {
    const settings = storeSettings({ workingDays: [1, 2, 3, 4, 5] });
    const estimate = estimateDelivery(IN_STOCK, 1, YEREVAN, null, at('2026-10-09T06:00:00.000Z'), settings);

    // Friday 10:00 + 0..1 transit days -> Fri .. Mon (Saturday is closed).
    expect(estimate).toMatchObject({ minDate: '2026-10-09', maxDate: '2026-10-12', maxDays: 3 });
  });

  it('honours the cutoff configured in the delivery block', () => {
    // BUG-013: the cutoff lives only in the delivery schedule block — there is
    // no per-method override to drift away from it.
    const estimate = estimateDelivery(
      IN_STOCK,
      1,
      YEREVAN,
      null,
      at('2026-10-05T09:00:00.000Z'), // Mon 13:00 in Yerevan
      storeSettings({ cutoffTime: '12:00' }),
    );

    expect(estimate.cutoffPassed).toBe(true);
    expect(estimate.minDays).toBe(1);
  });
});

describe('estimateDelivery — store timezone', () => {
  it('reads the wall clock in Asia/Yerevan regardless of the UTC instant', () => {
    // 20:30 UTC on 5 Oct is already 00:30 on 6 Oct in Yerevan.
    const clock = getStoreClock(at('2026-10-05T20:30:00.000Z'), 'Asia/Yerevan');

    expect(clock).toMatchObject({ dateKey: '2026-10-06', minutes: 30, weekday: 2 });
    expect(getStoreDateKey(at('2026-10-05T20:30:00.000Z'))).toBe('2026-10-06');
    expect(getStoreDateKey(MON_10)).toBe('2026-10-05');
  });

  it('treats a late-evening UTC order as a fresh Yerevan day', () => {
    const estimate = estimateDelivery(
      IN_STOCK,
      1,
      YEREVAN,
      null,
      at('2026-10-05T20:30:00.000Z'),
      storeSettings(),
    );

    expect(estimate.cutoffPassed).toBe(false);
    expect(estimate).toMatchObject({ minDate: '2026-10-06', maxDate: '2026-10-07', maxDays: 1 });
  });

  it('applies the cutoff in store time, not device time', () => {
    // 13:30 UTC = 17:30 Yerevan (past cutoff); 12:30 UTC = 16:30 (before).
    const late = estimateDelivery(IN_STOCK, 1, YEREVAN, null, at('2026-10-05T13:30:00.000Z'), storeSettings());
    const early = estimateDelivery(IN_STOCK, 1, YEREVAN, null, at('2026-10-05T12:30:00.000Z'), storeSettings());

    expect(late.cutoffPassed).toBe(true);
    expect(early.cutoffPassed).toBe(false);
  });
});

describe('estimateCartDelivery', () => {
  it('returns null for an empty cart', () => {
    expect(estimateCartDelivery([], YEREVAN, null, MON_10, storeSettings())).toBeNull();
  });

  it('promises the slowest line and flags the cart as on order', () => {
    const estimate = estimateCartDelivery(
      [
        { product: IN_STOCK, quantity: 1 },
        { product: onOrder(), quantity: 1 },
      ],
      YEREVAN,
      null,
      MON_10,
      storeSettings(),
    );

    expect(estimate).toMatchObject({
      mode: 'on_order',
      minDate: '2026-10-10',
      maxDate: '2026-10-14',
      minDays: 5,
      maxDays: 9,
    });
  });

  it('keeps the in-stock mode when every line is in stock', () => {
    const estimate = estimateCartDelivery(
      [
        { product: IN_STOCK, quantity: 1 },
        { product: { ...IN_STOCK, stock: 9 }, quantity: 2 },
      ],
      YEREVAN,
      null,
      MON_10,
      storeSettings(),
    );

    expect(estimate).toMatchObject({ mode: 'in_stock', maxDays: 1 });
  });

  it('never promises earlier than any single line', () => {
    const lines = [
      { product: IN_STOCK, quantity: 1 },
      { product: onOrder({ min: 10, max: 12 }), quantity: 1 },
    ];
    const cart = estimateCartDelivery(lines, YEREVAN, null, MON_10, storeSettings());

    for (const line of lines) {
      const single = estimateDelivery(line.product, line.quantity, YEREVAN, null, MON_10, storeSettings());
      expect(single.maxDays).toBeLessThanOrEqual(cart?.maxDays ?? -1);
      expect(cart?.maxDate.localeCompare(single.maxDate) ?? 0).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('delivery filter buckets', () => {
  it('buckets by the slowest day of the window', () => {
    expect(deliveryBucket(fakeEstimate({ maxDays: 0 }))).toBe('today');
    expect(deliveryBucket(fakeEstimate({ maxDays: 1 }))).toBe('tomorrow');
    expect(deliveryBucket(fakeEstimate({ maxDays: 3 }))).toBe('upto3');
    expect(deliveryBucket(fakeEstimate({ maxDays: 7 }))).toBe('upto7');
    expect(deliveryBucket(fakeEstimate({ maxDays: 8 }))).toBe('later');
    expect(deliveryBucket(null)).toBe('later');
    expect(deliveryBucket(fakeEstimate({ maxDays: 1, available: false }))).toBe('later');
  });

  it('matches inclusive speed buckets', () => {
    expect(matchesDeliverySpeed(null, 'any')).toBe(true);
    expect(matchesDeliverySpeed(null, undefined)).toBe(true);
    expect(matchesDeliverySpeed(null, 'today')).toBe(false);

    expect(matchesDeliverySpeed(fakeEstimate({ maxDays: 0 }), 'today')).toBe(true);
    expect(matchesDeliverySpeed(fakeEstimate({ maxDays: 1 }), 'today')).toBe(false);
    expect(matchesDeliverySpeed(fakeEstimate({ maxDays: 1 }), 'tomorrow')).toBe(true);
    expect(matchesDeliverySpeed(fakeEstimate({ maxDays: 3 }), 'upto3')).toBe(true);
    expect(matchesDeliverySpeed(fakeEstimate({ maxDays: 4 }), 'upto3')).toBe(false);
    expect(matchesDeliverySpeed(fakeEstimate({ maxDays: 7 }), 'upto7')).toBe(true);
    expect(matchesDeliverySpeed(fakeEstimate({ maxDays: 8 }), 'upto7')).toBe(false);
  });

  it('excludes unavailable products from every concrete speed', () => {
    const soldOut = fakeEstimate({ maxDays: 0, available: false, mode: 'out_of_stock' });

    expect(matchesDeliverySpeed(soldOut, 'today')).toBe(false);
    expect(matchesDeliverySpeed(soldOut, 'upto7')).toBe(false);
    expect(matchesDeliverySpeed(soldOut, 'any')).toBe(true);
  });
});

describe('delivery labels (hy + ru)', () => {
  it('renders the short relative labels', () => {
    expect(formatDeliveryLabel(fakeEstimate(), hyT, 'hy')).toBe('Այսօր');
    expect(formatDeliveryLabel(fakeEstimate({ minDays: 1, maxDays: 1 }), hyT, 'hy')).toBe('Վաղը');
    expect(formatDeliveryLabel(fakeEstimate({ minDays: 0, maxDays: 1 }), hyT, 'hy')).toBe(
      'Այսօր կամ վաղը',
    );
    expect(formatDeliveryLabel(fakeEstimate({ minDays: 2, maxDays: 2 }), hyT, 'hy')).toBe('2 օրից');

    expect(formatDeliveryLabel(fakeEstimate(), ruT, 'ru')).toBe('Сегодня');
    expect(formatDeliveryLabel(fakeEstimate({ minDays: 1, maxDays: 1 }), ruT, 'ru')).toBe('Завтра');
    expect(formatDeliveryLabel(fakeEstimate({ minDays: 0, maxDays: 1 }), ruT, 'ru')).toBe(
      'Сегодня или завтра',
    );
  });

  it('picks ru plural forms from the day count', () => {
    // 0 and 1 are special-cased (today / tomorrow), and windows wider than 7
    // (in stock) or 14 (on order) days fall back to formatted dates.
    const label = (days: number, mode: DeliveryMode = 'in_stock') =>
      formatDeliveryLabel(fakeEstimate({ minDays: days, maxDays: days, mode }), ruT, 'ru');

    expect(label(2)).toBe('через 2 дня');
    expect(label(3)).toBe('через 3 дня');
    expect(label(5)).toBe('через 5 дней');
    expect(label(7)).toBe('через 7 дней');
    expect(label(4, 'on_order')).toBe('Под заказ: через 4 дня');
    expect(label(11, 'on_order')).toBe('Под заказ: через 11 дней');
    expect(label(14, 'on_order')).toBe('Под заказ: через 14 дней');
  });

  it('uses a single hy plural form for every count', () => {
    const label = (days: number) =>
      formatDeliveryLabel(fakeEstimate({ minDays: days, maxDays: days }), hyT, 'hy');

    expect(label(2)).toBe('2 օրից');
    expect(label(5)).toBe('5 օրից');
    expect(label(7)).toBe('7 օրից');
  });

  it('renders day ranges and on-order/pickup prefixes', () => {
    expect(formatDeliveryLabel(fakeEstimate({ minDays: 2, maxDays: 3 }), ruT, 'ru')).toBe(
      'через 2–3 дн.',
    );
    expect(
      formatDeliveryLabel(fakeEstimate({ minDays: 5, maxDays: 5, mode: 'on_order' }), ruT, 'ru'),
    ).toBe('Под заказ: через 5 дней');
    expect(
      formatDeliveryLabel(fakeEstimate({ minDays: 5, maxDays: 5, mode: 'on_order' }), hyT, 'hy'),
    ).toBe('Պատվերով՝ 5 օրից');
    expect(
      formatDeliveryLabel(fakeEstimate({ minDays: 0, maxDays: 0, mode: 'pickup' }), hyT, 'hy'),
    ).toBe('Ինքնաստացում՝ Այսօր');
    expect(
      formatDeliveryLabel(fakeEstimate({ maxDays: 1, available: false }), ruT, 'ru'),
    ).toBe('Недоступно');
  });

  it('falls back to real dates for wide windows', () => {
    const wide = fakeEstimate({
      minDate: '2026-10-12',
      maxDate: '2026-10-21',
      minDays: 7,
      maxDays: 16,
      mode: 'on_order',
    });
    const label = formatDeliveryLabel(wide, ruT, 'ru');

    expect(label.startsWith('Под заказ: ')).toBe(true);
    expect(label).toContain('12');
    expect(label).toContain('21');
    expect(label).toContain('–');
  });

  it('exposes the bare window for "order anyway" sentences', () => {
    const estimate = fakeEstimate({ minDays: 5, maxDays: 5, mode: 'on_order' });

    expect(formatDeliveryRangeLabel(estimate, ruT, 'ru')).toBe('через 5 дней');
    expect(formatDeliveryRangeLabel(estimate, hyT, 'hy')).toBe('5 օրից');
  });

  it('formats dates per language', () => {
    const hy = formatDeliveryDate('2026-10-12', 'hy');
    const ru = formatDeliveryDate('2026-10-12', 'ru');

    expect(hy).toContain('12');
    expect(ru).toContain('12');
    expect(ru.toLowerCase()).toContain('окт');
    expect(hy).not.toBe(ru);
  });

  it('labels a stored promise relative to today and falls back to dates when past', () => {
    expect(
      formatPromisedLabel({ minDate: '2026-10-06', maxDate: '2026-10-06' }, ruT, 'ru', MON_10),
    ).toBe('Завтра');

    const past = formatPromisedLabel(
      { minDate: '2026-10-01', maxDate: '2026-10-02' },
      ruT,
      'ru',
      MON_10,
    );
    expect(past).toContain('1');
    expect(past).toContain('2');
    expect(past).toContain('–');
  });

  it('keeps the neutral range readable in both languages', () => {
    expect(formatPromiseRangeNeutral('2026-10-12', '2026-10-14')).toBe('12.10.2026 – 14.10.2026');
    expect(formatPromiseRangeNeutral('2026-10-12', '2026-10-12')).toBe('12.10.2026');
  });
});

describe('store clock helpers', () => {
  it('validates and shifts date keys across month/year boundaries', () => {
    expect(isValidDateKey('2026-10-05')).toBe(true);
    expect(isValidDateKey('2026-02-30')).toBe(false);
    expect(isValidDateKey('2026-1-5')).toBe(false);
    expect(addDaysToKey('2026-10-31', 1)).toBe('2026-11-01');
    expect(addDaysToKey('2026-12-31', 1)).toBe('2027-01-01');
    expect(diffDaysKeys('2026-10-05', '2026-10-12')).toBe(7);
  });

  it('advances whole working days only', () => {
    const settings = getDefaultDeliverySettings();

    expect(addWorkingDays('2026-10-05', 0, settings)).toBe('2026-10-05');
    expect(addWorkingDays('2026-10-10', 1, settings)).toBe('2026-10-12');
    expect(addWorkingDays('2026-10-11', 0, settings)).toBe('2026-10-12');
  });

  it('parses configured times with a safe fallback', () => {
    expect(parseTimeToMinutes('17:00', 0)).toBe(1020);
    expect(parseTimeToMinutes('9:05', 0)).toBe(545);
    expect(parseTimeToMinutes('25:00', 60)).toBe(60);
    expect(parseTimeToMinutes('7:5', 60)).toBe(60);
    expect(parseTimeToMinutes(undefined, 90)).toBe(90);
  });

  it('counts down to the cutoff only on working days', () => {
    const settings = getDefaultDeliverySettings();

    expect(getCutoffCountdown(MON_10, settings)).toEqual({ minutesLeft: 420, active: true });
    expect(getCutoffCountdown(MON_16_45, settings)).toEqual({ minutesLeft: 15, active: true });
    expect(getCutoffCountdown(MON_18, settings)).toEqual({ minutesLeft: 0, active: false });
    expect(getCutoffCountdown(SUN_10, settings)).toEqual({ minutesLeft: 0, active: false });

    expect(formatCountdownParts(135)).toEqual({ hours: 2, minutes: 15 });
  });

  it('schedules the next refresh at the cutoff or on a short poll', () => {
    const settings = getDefaultDeliverySettings();

    expect(getNextCutoffRefreshDelayMs(MON_16_45, settings)).toBe(15 * 60_000);
    expect(getNextCutoffRefreshDelayMs(MON_10, settings)).toBe(30 * 60_000);
    expect(getNextCutoffRefreshDelayMs(MON_18, settings)).toBe(15 * 60_000);
  });

  it('flags overdue and at-risk promises for open orders only', () => {
    expect(isPromiseOverdue({ promisedMaxDate: '2026-10-04', status: 'pending' }, MON_10)).toBe(true);
    expect(isPromiseOverdue({ promisedMaxDate: '2026-10-06', status: 'pending' }, MON_10)).toBe(false);
    expect(isPromiseOverdue({ promisedMaxDate: '2026-10-04', status: 'delivered' }, MON_10)).toBe(false);
    expect(isPromiseOverdue({ status: 'pending' }, MON_10)).toBe(false);

    expect(isPromiseAtRisk({ promisedMaxDate: '2026-10-07', status: 'shipped' }, 2, MON_10)).toBe(true);
    expect(isPromiseAtRisk({ promisedMaxDate: '2026-10-20', status: 'shipped' }, 2, MON_10)).toBe(false);
    expect(isPromiseAtRisk({ promisedMaxDate: '2026-10-07', status: 'cancelled' }, 2, MON_10)).toBe(false);
  });
});

describe('resolveDeliverySettings', () => {
  it('falls back to the defaults when settings are missing', () => {
    expect(resolveDeliverySettings(null)).toEqual(getDefaultDeliverySettings());
    expect(getDefaultDeliverySettings()).toMatchObject({
      timezone: 'Asia/Yerevan',
      cutoffTime: '17:00',
      workingDays: [1, 2, 3, 4, 5, 6],
      defaultSupplierLeadTime: { min: 5, max: 7 },
      allowOnOrderPurchases: true,
      splitShipments: false,
    });
  });

  it('sanitises partial or malformed values', () => {
    const resolved = resolveDeliverySettings({
      delivery: {
        timezone: '  ',
        cutoffTime: '',
        workingDays: [],
        holidays: ['2026-10-06', 'nope'],
        handlingDaysInStock: { min: 5, max: 2 },
        defaultSupplierLeadTime: { min: -3, max: 4 },
        pickupReadyDays: { min: 0, max: 1 },
        allowOnOrderPurchases: false,
        splitShipments: true,
      },
    });

    expect(resolved.timezone).toBe('Asia/Yerevan');
    expect(resolved.cutoffTime).toBe('17:00');
    expect(resolved.workingDays).toEqual([1, 2, 3, 4, 5, 6]);
    expect(resolved.holidays).toEqual(['2026-10-06']);
    expect(resolved.handlingDaysInStock).toEqual({ min: 2, max: 5 });
    expect(resolved.defaultSupplierLeadTime).toEqual({ min: 0, max: 4 });
    expect(resolved.allowOnOrderPurchases).toBe(false);
    expect(resolved.splitShipments).toBe(true);
  });
});
