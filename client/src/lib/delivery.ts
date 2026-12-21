import { format } from 'date-fns';
import { hy as hyLocale, ru as ruLocale } from 'date-fns/locale';
import type {
  DayRange,
  DeliveryBucket,
  DeliveryEstimate,
  DeliveryMode,
  DeliveryProductInput,
  DeliverySettings,
  DeliverySpeedFilter,
  Locale,
  ProductAvailabilityType,
  ShippingMethod,
  ShippingMethodConfig,
  StoreSettings,
} from '../services/types';

/**
 * Single source of truth for "arrives in N days".
 *
 * Everything here is pure: no DB access, no React, no `Date.now()` defaults that
 * would differ between callers. The same functions feed catalog chips, the
 * delivery filter, the product page, cart/checkout and the order promise, so a
 * promise can never be earlier than the calculation.
 */

export const DEFAULT_DELIVERY_TIMEZONE = 'Asia/Yerevan';

export type DeliveryTranslate = (
  key: string,
  params?: Record<string, string | number>,
) => string;

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const YEREVAN_HINTS = ['yerevan', 'erevan', 'երեւան', 'երևան', 'ереван'];

export const METHOD_TRANSIT_DEFAULTS: Record<
  'yerevan_courier' | 'regions_courier' | 'pickup',
  DayRange
> = {
  yerevan_courier: { min: 0, max: 1 },
  regions_courier: { min: 1, max: 3 },
  pickup: { min: 0, max: 0 },
};

export function getDefaultDeliverySettings(): DeliverySettings {
  return {
    timezone: DEFAULT_DELIVERY_TIMEZONE,
    cutoffTime: '17:00',
    workingDays: [1, 2, 3, 4, 5, 6],
    holidays: [],
    handlingDaysInStock: { min: 0, max: 0 },
    defaultSupplierLeadTime: { min: 5, max: 7 },
    pickupReadyDays: { min: 0, max: 0 },
    allowOnOrderPurchases: true,
    splitShipments: false,
  };
}

function normalizeRange(
  value: DayRange | undefined,
  fallback: DayRange,
): DayRange {
  if (!value) return { ...fallback };
  const min = Number.isFinite(value.min) ? Math.max(0, Math.round(value.min)) : fallback.min;
  const max = Number.isFinite(value.max) ? Math.max(0, Math.round(value.max)) : fallback.max;
  return min <= max ? { min, max } : { min: max, max: min };
}

function normalizeWorkingDays(value: number[] | undefined, fallback: number[]): number[] {
  if (!Array.isArray(value)) return [...fallback];
  const clean = Array.from(
    new Set(
      value
        .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
        .map((d) => Number(d)),
    ),
  ).sort((a, b) => a - b);
  return clean.length > 0 ? clean : [...fallback];
}

/** Merge persisted settings over the built-in defaults. Never throws. */
export function resolveDeliverySettings(
  settings?: Partial<StoreSettings> | null,
): DeliverySettings {
  const defaults = getDefaultDeliverySettings();
  const raw = settings?.delivery;
  if (!raw) return defaults;
  return {
    timezone: raw.timezone?.trim() || defaults.timezone,
    cutoffTime: raw.cutoffTime?.trim() || defaults.cutoffTime,
    workingDays: normalizeWorkingDays(raw.workingDays, defaults.workingDays),
    holidays: Array.isArray(raw.holidays)
      ? raw.holidays.filter((h) => /^\d{4}-\d{2}-\d{2}$/.test(h))
      : defaults.holidays,
    handlingDaysInStock: normalizeRange(raw.handlingDaysInStock, defaults.handlingDaysInStock),
    defaultSupplierLeadTime: normalizeRange(
      raw.defaultSupplierLeadTime,
      defaults.defaultSupplierLeadTime,
    ),
    pickupReadyDays: normalizeRange(raw.pickupReadyDays, defaults.pickupReadyDays),
    allowOnOrderPurchases:
      typeof raw.allowOnOrderPurchases === 'boolean'
        ? raw.allowOnOrderPurchases
        : defaults.allowOnOrderPurchases,
    splitShipments:
      typeof raw.splitShipments === 'boolean' ? raw.splitShipments : defaults.splitShipments,
  };
}

function toConfigId(id: ShippingMethod): 'yerevan_courier' | 'regions_courier' | 'pickup' {
  if (id === 'pickup') return 'pickup';
  if (id === 'regions_courier') return 'regions_courier';
  return 'yerevan_courier';
}

function fallbackEta(): { hy: string; ru: string } {
  return { hy: '', ru: '' };
}

/** Resolve a method config, filling transit defaults when settings omit them. */
export function resolveShippingMethodConfig(
  method: ShippingMethodConfig | ShippingMethod | null | undefined,
  settings?: Partial<StoreSettings> | null,
  regionId?: string | null,
): ShippingMethodConfig {
  const methodId: ShippingMethod =
    typeof method === 'string' ? method : method?.id ?? 'yerevan_courier';
  const configId = toConfigId(methodId);
  const fromSettings =
    typeof method === 'object' && method !== null
      ? method
      : settings?.shippingMethods?.find((m) => m.id === configId);
  const fallback: ShippingMethodConfig = {
    id: configId,
    enabled: true,
    cost: 0,
    eta: fallbackEta(),
    transitDays: METHOD_TRANSIT_DEFAULTS[configId],
  };
  const resolved = {
    ...fallback,
    ...fromSettings,
    enabled: fromSettings?.enabled ?? (settings?.shippingMethods ? false : true),
    id: configId,
    eta: fromSettings?.eta ?? fallback.eta,
    transitDays: normalizeRange(fromSettings?.transitDays, METHOD_TRANSIT_DEFAULTS[configId]),
  };
  if (configId === 'pickup') return { ...resolved, cost: 0 };
  const zone = settings?.regions?.find((row) => row.id === regionId);
  if (zone) {
    const legacy = zone.legacyTariffs?.[configId];
    return { ...resolved, enabled: zone.enabled ?? resolved.enabled,
      cost: legacy?.shippingCost ?? zone.shippingCost, freeAbove: legacy?.freeAbove ?? zone.freeAbove ?? resolved.freeAbove,
      transitDays: zone.transitDays ?? resolved.regionTransitDays?.[zone.id] ?? resolved.transitDays,
      regionTransitDays: { ...resolved.regionTransitDays, [zone.id]: zone.transitDays ?? resolved.regionTransitDays?.[zone.id] ?? resolved.transitDays },
      eta: zone.description ?? resolved.eta };
  }
  return regionId && settings?.regions ? { ...resolved, enabled: false } : resolved;
}

/** Yerevan vs regions, inferred from the selected region/city. */
export function resolveMethodForRegion(
  region: string | null | undefined,
): 'yerevan_courier' | 'regions_courier' {
  const normalized = (region ?? '').trim().toLowerCase();
  if (!normalized) return 'yerevan_courier';
  if (YEREVAN_HINTS.some((hint) => normalized.includes(hint))) return 'yerevan_courier';
  return 'regions_courier';
}

// ---------------- store-clock helpers (timezone safe) ----------------

const partsFormatterCache = new Map<string, Intl.DateTimeFormat>();
const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export type StoreClock = {
  dateKey: string; // 'YYYY-MM-DD' in store timezone
  year: number;
  month: number;
  day: number;
  minutes: number; // minutes since local midnight
  weekday: number; // 0=Sun
};

function getPartsFormatter(timezone: string): Intl.DateTimeFormat {
  const cached = partsFormatterCache.get(timezone);
  if (cached) return cached;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      weekday: 'short',
    });
  } catch {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      weekday: 'short',
    });
  }
  partsFormatterCache.set(timezone, formatter);
  return formatter;
}

/** Current wall clock inside the store timezone, independent of device tz. */
export function getStoreClock(now: Date, timezone: string): StoreClock {
  const timeMs = now.getTime();
  // Catalog/filter paths call this once per product with the same instant, and
  // `Intl.formatToParts` is the expensive part. The result is a pure function of
  // (instant, timezone), so a one-entry cache keeps a 300-product sweep from
  // re-formatting the same date. Callers must treat the value as read-only.
  if (Number.isFinite(timeMs)) {
    const cacheKey = `${timezone}|${timeMs}`;
    if (clockCache && clockCache.key === cacheKey) return clockCache.clock;
    const clock = computeStoreClock(now, timezone);
    clockCache = { key: cacheKey, clock };
    return clock;
  }
  return computeStoreClock(now, timezone);
}

let clockCache: { key: string; clock: StoreClock } | null = null;

function computeStoreClock(now: Date, timezone: string): StoreClock {
  const parts = getPartsFormatter(timezone).formatToParts(now);
  let year = 1970;
  let month = 1;
  let day = 1;
  let hour = 0;
  let minute = 0;
  let weekday = 0;
  for (const part of parts) {
    switch (part.type) {
      case 'year':
        year = Number(part.value);
        break;
      case 'month':
        month = Number(part.value);
        break;
      case 'day':
        day = Number(part.value);
        break;
      case 'hour':
        hour = Number(part.value) % 24;
        break;
      case 'minute':
        minute = Number(part.value);
        break;
      case 'weekday':
        weekday = WEEKDAY_INDEX[part.value] ?? 0;
        break;
      default:
        break;
    }
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    dateKey: `${year}-${pad(month)}-${pad(day)}`,
    year,
    month,
    day,
    minutes: hour * 60 + minute,
    weekday,
  };
}

export function dateKeyToUtcMs(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y || 1970, (m || 1) - 1, d || 1);
}

/** Strict `YYYY-MM-DD` check that also rejects impossible calendar dates. */
export function isValidDateKey(key: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const [y, m, d] = key.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const utc = Date.UTC(y, m - 1, d);
  return new Date(utc).toISOString().slice(0, 10) === key;
}

export function addDaysToKey(key: string, days: number): string {
  return new Date(dateKeyToUtcMs(key) + days * DAY_MS).toISOString().slice(0, 10);
}

export function getKeyWeekday(key: string): number {
  return new Date(dateKeyToUtcMs(key)).getUTCDay();
}

export function diffDaysKeys(from: string, to: string): number {
  return Math.round((dateKeyToUtcMs(to) - dateKeyToUtcMs(from)) / DAY_MS);
}

/** Today's `YYYY-MM-DD` key inside the store timezone. */
export function getStoreDateKey(
  now: Date = new Date(),
  settings?: Partial<StoreSettings> | null,
): string {
  return getStoreClock(now, resolveDeliverySettings(settings).timezone).dateKey;
}

/** Open order whose promised window has already passed (admin "late" filter). */
export function isPromiseOverdue(
  order: { promisedMaxDate?: string; status: string },
  now: Date = new Date(),
  settings?: Partial<StoreSettings> | null,
): boolean {
  if (!order.promisedMaxDate) return false;
  if (order.status === 'delivered' || order.status === 'cancelled' || order.status === 'returned') {
    return false;
  }
  return order.promisedMaxDate < getStoreDateKey(now, settings);
}

/** Open order whose promised window ends within `withinDays` days. */
export function isPromiseAtRisk(
  order: { promisedMaxDate?: string; status: string },
  withinDays = 2,
  now: Date = new Date(),
  settings?: Partial<StoreSettings> | null,
): boolean {
  if (!order.promisedMaxDate) return false;
  if (order.status === 'delivered' || order.status === 'cancelled' || order.status === 'returned') {
    return false;
  }
  return diffDaysKeys(getStoreDateKey(now, settings), order.promisedMaxDate) <= withinDays;
}

export function isWorkingDayKey(key: string, settings: DeliverySettings): boolean {
  return (
    settings.workingDays.includes(getKeyWeekday(key)) && !settings.holidays.includes(key)
  );
}

function rollForwardToWorkingDay(key: string, settings: DeliverySettings): string {
  let cursor = key;
  for (let i = 0; i < 400; i += 1) {
    if (isWorkingDayKey(cursor, settings)) return cursor;
    cursor = addDaysToKey(cursor, 1);
  }
  return cursor;
}

/** Advance `days` working days from `startKey` (0 keeps `startKey` itself). */
export function addWorkingDays(
  startKey: string,
  days: number,
  settings: DeliverySettings,
): string {
  let cursor = rollForwardToWorkingDay(startKey, settings);
  let remaining = Math.max(0, Math.round(days));
  while (remaining > 0) {
    cursor = rollForwardToWorkingDay(addDaysToKey(cursor, 1), settings);
    remaining -= 1;
  }
  return cursor;
}

export function parseTimeToMinutes(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return fallback;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return fallback;
  if (hours > 23 || minutes > 59) return fallback;
  return hours * 60 + minutes;
}

/** Minutes until today's cutoff; `null` when today is not a working day. */
export function getCutoffCountdown(
  now: Date,
  settings: DeliverySettings,
): { minutesLeft: number; active: boolean } {
  const clock = getStoreClock(now, settings.timezone);
  const cutoff = parseTimeToMinutes(settings.cutoffTime, 17 * 60);
  const workingToday = isWorkingDayKey(clock.dateKey, settings);
  if (!workingToday) return { minutesLeft: 0, active: false };
  const minutesLeft = cutoff - clock.minutes;
  return { minutesLeft: Math.max(0, minutesLeft), active: minutesLeft > 0 };
}

/**
 * Delay until the cutoff-driven labels can change:
 * the cutoff instant when it is still ahead of us, otherwise the next store midnight.
 */
export function getNextCutoffRefreshDelayMs(
  now: Date,
  settings: DeliverySettings,
): number {
  const { minutesLeft, active } = getCutoffCountdown(now, settings);
  if (active) return Math.min(30 * 60_000, Math.max(1_000, minutesLeft * 60_000));
  // Past the cutoff (or a non-working day): re-check every 15 minutes — cheap and
  // always recovers before the next store-day boundary matters.
  return 15 * 60_000;
}

// ---------------- the single calculation ----------------

function resolveAvailability(
  product: DeliveryProductInput,
): ProductAvailabilityType {
  if (product.availabilityType) return product.availabilityType;
  // Without an explicit commercial setting only physical availability can be
  // reported: never invent an on-order promise or claim false in-stock (BUG-015).
  return product.stock > 0 ? 'in_stock' : 'out_of_stock';
}

function resolveTransit(
  method: ShippingMethodConfig,
  methodId: ShippingMethod,
  region: string | null | undefined,
): DayRange {
  const configId = toConfigId(methodId);
  if (configId === 'pickup') return { min: 0, max: 0 };
  const regionKey = (region ?? '').trim();
  const regionOverride = regionKey ? method.regionTransitDays?.[regionKey] : undefined;
  return normalizeRange(regionOverride ?? method.transitDays, METHOD_TRANSIT_DEFAULTS[configId]);
}

type RawEstimateInput = {
  product: DeliveryProductInput;
  quantity: number;
  method: ShippingMethodConfig | ShippingMethod | null | undefined;
  region: string | null | undefined;
  now: Date;
  settings: DeliverySettings;
};

function computeEstimate({
  product,
  quantity,
  method,
  region,
  now,
  settings,
}: RawEstimateInput): DeliveryEstimate {
  const methodConfig = resolveShippingMethodConfig(method, { delivery: settings });
  const methodId = methodConfig.id;
  const isPickup = methodId === 'pickup';
  const availability = resolveAvailability(product);
  const requestedQty = Math.max(1, Math.floor(Number.isFinite(quantity) ? quantity : 1));
  const availableStock = Math.max(0, Math.floor(product.stock));
  const needsSupplier =
    availability === 'on_order' ||
    availability === 'out_of_stock' ||
    (availability === 'in_stock' && requestedQty > availableStock);

  let mode: DeliveryMode;
  if (availability === 'discontinued') {
    mode = 'discontinued';
  } else if (availability === 'out_of_stock') {
    mode = 'out_of_stock';
  } else if (needsSupplier) {
    mode = 'on_order';
  } else if (isPickup) {
    mode = 'pickup';
  } else {
    mode = 'in_stock';
  }

  const available = !methodConfig.enabled ? false :
    mode === 'discontinued'
      ? false
      : mode === 'out_of_stock' || mode === 'on_order'
        ? settings.allowOnOrderPurchases
        : true;

  const clock = getStoreClock(now, settings.timezone);
  // BUG-013: the cutoff lives only in the delivery schedule block — the
  // per-method mirror was removed as a redundant field.
  const cutoffMinutes = parseTimeToMinutes(settings.cutoffTime, 17 * 60);
  const cutoffPassed = clock.minutes >= cutoffMinutes;

  if (mode === 'discontinued') {
    return {
      minDate: clock.dateKey,
      maxDate: clock.dateKey,
      minDays: 0,
      maxDays: 0,
      mode,
      methodId,
      available: false,
      cutoffPassed,
      labelKey: 'delivery.label.notAvailable',
      labelParams: {},
    };
  }

  const handling: DayRange = isPickup
    ? settings.pickupReadyDays
    : {
        min: Math.max(
          0,
          Math.round(product.handlingDays ?? settings.handlingDaysInStock.min),
        ),
        max: Math.max(
          0,
          Math.round(
            product.handlingDays ??
              Math.max(settings.handlingDaysInStock.min, settings.handlingDaysInStock.max),
          ),
        ),
      };

  const lead: DayRange = needsSupplier
    ? normalizeRange(product.leadTimeDays, settings.defaultSupplierLeadTime)
    : { min: 0, max: 0 };

  const transit = resolveTransit(methodConfig, methodId, region);

  const startKey = cutoffPassed ? addDaysToKey(clock.dateKey, 1) : clock.dateKey;
  const readyMin = addWorkingDays(startKey, lead.min + handling.min, settings);
  const readyMax = addWorkingDays(startKey, lead.max + handling.max, settings);
  const minDate = addWorkingDays(readyMin, transit.min, settings);
  const maxDate = addWorkingDays(readyMax, transit.max, settings);
  const safeMinDate = diffDaysKeys(clock.dateKey, minDate) <= diffDaysKeys(clock.dateKey, maxDate)
    ? minDate
    : maxDate;
  const minDays = Math.max(0, diffDaysKeys(clock.dateKey, safeMinDate));
  const maxDays = Math.max(minDays, diffDaysKeys(clock.dateKey, maxDate));

  const base = {
    minDate: safeMinDate,
    maxDate,
    minDays,
    maxDays,
    mode,
    methodId,
    available,
    cutoffPassed,
  } satisfies Omit<DeliveryEstimate, 'labelKey' | 'labelParams'>;

  const label = buildLabelKey(base);
  return { ...base, ...label };
}

type LabelSeed = {
  minDate: string;
  maxDate: string;
  minDays: number;
  maxDays: number;
  mode: DeliveryMode;
  available: boolean;
};

const WIDE_RANGE_THRESHOLD = 7;
const ON_ORDER_RANGE_THRESHOLD = 14;

function buildLabelKey(seed: LabelSeed): {
  labelKey: string;
  labelParams: Record<string, string | number>;
} {
  if (!seed.available) {
    return { labelKey: 'delivery.label.notAvailable', labelParams: {} };
  }
  const isOnOrder = seed.mode === 'on_order' || seed.mode === 'out_of_stock';
  const threshold = isOnOrder ? ON_ORDER_RANGE_THRESHOLD : WIDE_RANGE_THRESHOLD;
  if (seed.maxDays <= 0) {
    return { labelKey: 'delivery.label.today', labelParams: {} };
  }
  if (seed.minDays === 1 && seed.maxDays === 1) {
    return { labelKey: 'delivery.label.tomorrow', labelParams: {} };
  }
  if (seed.minDays === 0 && seed.maxDays === 1) {
    return { labelKey: 'delivery.label.todayOrTomorrow', labelParams: {} };
  }
  if (seed.minDays === seed.maxDays && seed.maxDays <= threshold) {
    return {
      labelKey: 'delivery.label.inDays',
      labelParams: { count: seed.minDays },
    };
  }
  if (seed.maxDays <= threshold && seed.minDays >= 0) {
    return {
      labelKey: 'delivery.label.daysRange',
      labelParams: { min: seed.minDays, max: seed.maxDays },
    };
  }
  return { labelKey: 'delivery.label.dateRange', labelParams: {} };
}

/**
 * The one and only delivery estimate.
 *
 * @param product  stock + optional delivery fields
 * @param quantity requested quantity (items above stock fall back to the lead time)
 * @param method   a `ShippingMethodConfig` (preferred) or a method id
 * @param region   selected region/city id — used for per-region transit overrides
 * @param now      injected clock (pass a fixed date in tests)
 * @param settings store settings (or a partial object); defaults are applied
 */
export function estimateDelivery(
  product: DeliveryProductInput,
  quantity: number,
  method: ShippingMethodConfig | ShippingMethod | null | undefined,
  region: string | null | undefined,
  now: Date = new Date(),
  settings?: Partial<StoreSettings> | null,
): DeliveryEstimate {
  return computeEstimate({
    product,
    quantity,
    // Resolve the method against the full store settings BEFORE narrowing to
    // `DeliverySettings`, otherwise id-based callers (catalog filter, API sort,
    // admin preview) would silently lose configured transit days and per-region
    // overrides.
    method: resolveShippingMethodConfig(method, settings, region),
    region,
    now,
    settings: resolveDeliverySettings(settings),
  });
}

export type CartDeliveryLine = {
  product: DeliveryProductInput;
  quantity: number;
};

/**
 * Cart/order level promise = the SLOWEST line. Split shipments never shorten
 * the overall promise, so we always show the single slowest window.
 */
export function estimateCartDelivery(
  lines: CartDeliveryLine[],
  method: ShippingMethodConfig | ShippingMethod | null | undefined,
  region: string | null | undefined,
  now: Date = new Date(),
  settings?: Partial<StoreSettings> | null,
): DeliveryEstimate | null {
  if (!lines || lines.length === 0) return null;
  const resolved = resolveDeliverySettings(settings);
  const methodConfig = resolveShippingMethodConfig(method, settings, region);
  const estimates = lines.map((line) =>
    computeEstimate({
      product: line.product,
      quantity: line.quantity,
      method: methodConfig,
      region,
      now,
      settings: resolved,
    }),
  );
  let slowest = estimates[0];
  for (const estimate of estimates) {
    if (
      estimate.maxDays > slowest.maxDays ||
      (estimate.maxDays === slowest.maxDays && estimate.minDays > slowest.minDays)
    ) {
      slowest = estimate;
    }
  }
  const modes = new Set(estimates.map((e) => e.mode));
  const mode: DeliveryMode =
    modes.size === 1
      ? slowest.mode
      : estimates.some((e) => e.mode === 'on_order' || e.mode === 'out_of_stock')
        ? 'on_order'
        : slowest.mode;
  const label = buildLabelKey({ ...slowest, mode });
  return { ...slowest, mode, ...label };
}

export function deliveryEstimateSignature(estimate: DeliveryEstimate | null): string {
  if (!estimate) return '';
  return `${estimate.minDate}|${estimate.maxDate}|${estimate.mode}|${estimate.available ? 1 : 0}`;
}

/**
 * Partial fulfilment is only announced when the store enables it AND the
 * purchasable lines really carry different promises (otherwise the order ships
 * as one parcel and the note would be false).
 */
export function cartHasSplitShipments(
  splitShipments: boolean | undefined,
  lines: Array<{ available: boolean; signature: string }>,
): boolean {
  if (!splitShipments) return false;
  const seen = new Set<string>();
  for (const line of lines) {
    if (!line.available) continue;
    seen.add(line.signature);
    if (seen.size > 1) return true;
  }
  return false;
}

/** Inclusive bucket — a faster promise also satisfies a slower bucket. */
export function deliveryBucket(estimate: DeliveryEstimate | null): DeliveryBucket {
  if (!estimate || !estimate.available) return 'later';
  if (estimate.maxDays <= 0) return 'today';
  if (estimate.maxDays <= 1) return 'tomorrow';
  if (estimate.maxDays <= 3) return 'upto3';
  if (estimate.maxDays <= 7) return 'upto7';
  return 'later';
}

export function matchesDeliverySpeed(
  estimate: DeliveryEstimate | null,
  speed: DeliverySpeedFilter | undefined,
): boolean {
  if (!speed || speed === 'any') return true;
  if (!estimate || !estimate.available) return false;
  switch (speed) {
    case 'today':
      return estimate.maxDays <= 0;
    case 'tomorrow':
      return estimate.maxDays <= 1;
    case 'upto3':
      return estimate.maxDays <= 3;
    case 'upto7':
      return estimate.maxDays <= 7;
    default:
      return true;
  }
}

/** Pickup readiness — true when the item can be collected today. */
export function isPickupReadyToday(
  product: DeliveryProductInput,
  now: Date = new Date(),
  settings?: Partial<StoreSettings> | null,
): boolean {
  if (product.pickupReady === false) return false;
  const estimate = estimateDelivery(product, 1, 'pickup', null, now, settings);
  return estimate.available && estimate.mode === 'pickup' && estimate.maxDays <= 0;
}

// ---------------- labels ----------------

/**
 * Promised-date formatting is driven by date-fns locales, not `Intl`.
 *
 * Small-ICU browser builds (headless Chromium, embedded webviews) silently
 * fall back to English for `hy-AM`, which printed `Mon 7 Dec` inside an
 * Armenian page. date-fns ships the locale data with the bundle, so the
 * weekday/month names are correct in every build and match the rest of the
 * app's `formatShortDate()` output.
 */
export function formatDeliveryDate(key: string, lang: Locale): string {
  const noonUtc = dateKeyToUtcMs(key) + 12 * HOUR_MS;
  const date = new Date(noonUtc);
  if (Number.isNaN(date.getTime())) return key;
  return format(date, 'EEE, d MMM', { locale: lang === 'ru' ? ruLocale : hyLocale });
}

/**
 * Language-neutral `DD.MM.YYYY – DD.MM.YYYY` range used in stored order history
 * notes, outbox notifications and audit summaries (readable in hy and ru).
 */
export function formatPromiseRangeNeutral(minDate: string, maxDate: string): string {
  const format = (key: string) => {
    const parts = key.split('-');
    return parts.length === 3 ? `${parts[2]}.${parts[1]}.${parts[0]}` : key;
  };
  const from = format(minDate);
  const to = format(maxDate);
  return from === to ? from : `${from} – ${to}`;
}

function pluralDayKey(count: number, lang: Locale): string {
  if (lang === 'hy') {
    return count === 1 ? 'delivery.label.daysOne' : 'delivery.label.daysMany';
  }
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'delivery.label.daysOne';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return 'delivery.label.daysFew';
  }
  return 'delivery.label.daysMany';
}

function renderRangeLabel(
  seed: LabelSeed,
  translate: DeliveryTranslate,
  lang: Locale,
): string {
  const { labelKey, labelParams } = buildLabelKey(seed);
  const resolvedKey =
    labelKey === 'delivery.label.inDays'
      ? pluralDayKey(seed.minDays, lang)
      : labelKey;
  const params: Record<string, string | number> = { ...labelParams };
  if (resolvedKey === 'delivery.label.dateRange') {
    params.from = formatDeliveryDate(seed.minDate, lang);
    params.to = formatDeliveryDate(seed.maxDate, lang);
  }
  return translate(resolvedKey, params);
}

function formatLabelFromSeed(
  seed: LabelSeed,
  translate: DeliveryTranslate,
  lang: Locale,
): string {
  const rangeLabel = renderRangeLabel(seed, translate, lang);
  if (!seed.available) return rangeLabel;
  if (seed.mode === 'on_order' || seed.mode === 'out_of_stock') {
    return translate('delivery.label.onOrderPrefix', { range: rangeLabel });
  }
  if (seed.mode === 'pickup') {
    return translate('delivery.label.pickupPrefix', { range: rangeLabel });
  }
  return rangeLabel;
}

/** Localized one-line label, e.g. "Tomorrow" or "On order, 6–9 days". */
export function formatDeliveryLabel(
  estimate: DeliveryEstimate,
  translate: DeliveryTranslate,
  lang: Locale,
): string {
  return formatLabelFromSeed(estimate, translate, lang);
}

/**
 * The bare window without the on-order/pickup prefix — used inside sentences
 * such as "Order anyway (5–7 days)".
 */
export function formatDeliveryRangeLabel(
  estimate: DeliveryEstimate,
  translate: DeliveryTranslate,
  lang: Locale,
): string {
  return renderRangeLabel(estimate, translate, lang);
}

/** Label for a stored promise range (order confirmation, tracking, invoice). */
export function formatPromisedLabel(
  promise: { minDate: string; maxDate: string; mode?: DeliveryMode },
  translate: DeliveryTranslate,
  lang: Locale,
  now: Date = new Date(),
  settings?: Partial<StoreSettings> | null,
): string {
  const resolved = resolveDeliverySettings(settings);
  const clock = getStoreClock(now, resolved.timezone);
  const minDays = diffDaysKeys(clock.dateKey, promise.minDate);
  const maxDays = diffDaysKeys(clock.dateKey, promise.maxDate);
  const mode = promise.mode ?? 'in_stock';
  const isPast = maxDays < 0;
  const seed: LabelSeed = {
    minDate: promise.minDate,
    maxDate: promise.maxDate,
    minDays: isPast ? -1 : Math.max(0, minDays),
    maxDays: isPast ? -1 : Math.max(0, maxDays),
    mode,
    available: true,
  };
  if (isPast) {
    return translate('delivery.label.dateRange', {
      from: formatDeliveryDate(promise.minDate, lang),
      to: formatDeliveryDate(promise.maxDate, lang),
    });
  }
  return formatLabelFromSeed(seed, translate, lang);
}

/** "2 h 15 min" style countdown used by the cutoff hint. */
export function formatCountdownParts(totalMinutes: number): {
  hours: number;
  minutes: number;
} {
  const safe = Math.max(0, Math.floor(totalMinutes));
  return { hours: Math.floor(safe / 60), minutes: safe % 60 };
}

/**
 * Convenience wrapper: the promise the customer would get if they ordered now.
 * Returns `null` when the product cannot be promised at all.
 */
export function estimateForRegion(
  product: DeliveryProductInput,
  quantity: number,
  region: string | null | undefined,
  now: Date = new Date(),
  settings?: Partial<StoreSettings> | null,
): DeliveryEstimate {
  const methodId = resolveMethodForRegion(region);
  return estimateDelivery(product, quantity, methodId, region, now, settings);
}
