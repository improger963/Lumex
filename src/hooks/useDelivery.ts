import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_SHIPPING_METHODS } from '../lib/constants';
import {
  estimateCartDelivery,
  estimateDelivery,
  formatDeliveryLabel,
  formatDeliveryRangeLabel,
  formatPromisedLabel,
  resolveDeliverySettings,
  resolveMethodForRegion,
  resolveShippingMethodConfig,
  type DeliveryTranslate,
} from '../lib/delivery';
import type {
  DeliveryEstimate,
  DeliveryProductInput,
  DeliverySettings,
  Locale,
  ShippingMethod,
  ShippingMethodConfig,
  StoreSettings,
} from '../services/types';
import { useUiStore } from '../store/uiStore';
import { useStoreSettings } from './useStoreSettings';

/** Remembered delivery region (fallback: Yerevan). */
const REGION_STORAGE_KEY = 'lumex_delivery_region';
export const DEFAULT_REGION_ID = 'yerevan';

function readStoredRegion(): string {
  if (typeof window === 'undefined') return DEFAULT_REGION_ID;
  try {
    const stored = window.localStorage.getItem(REGION_STORAGE_KEY);
    return stored?.trim() || DEFAULT_REGION_ID;
  } catch {
    return DEFAULT_REGION_ID;
  }
}

export function persistDeliveryRegion(region: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(REGION_STORAGE_KEY, region);
  } catch {
    // Storage can be unavailable in private mode — the in-memory value still works.
  }
}

/**
 * One shared clock for the whole app. Every delivery chip/filter/checkout block
 * subscribes to it, so the cutoff boundary produces a single re-render pass
 * instead of one timer per card — and it re-syncs when the tab becomes visible.
 */
const CLOCK_TICK_MS = 30_000;
let sharedNow = new Date();
let sharedTimer: number | null = null;
const clockListeners = new Set<() => void>();

function emitClockTick(): void {
  sharedNow = new Date();
  for (const listener of clockListeners) listener();
}

function handleClockVisibility(): void {
  if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
    emitClockTick();
  }
}

function subscribeSharedClock(listener: () => void): () => void {
  clockListeners.add(listener);
  if (typeof window !== 'undefined') {
    if (sharedTimer === null) {
      sharedTimer = window.setInterval(emitClockTick, CLOCK_TICK_MS);
      document.addEventListener('visibilitychange', handleClockVisibility);
    }
  }
  return () => {
    clockListeners.delete(listener);
    if (clockListeners.size === 0 && sharedTimer !== null) {
      window.clearInterval(sharedTimer);
      sharedTimer = null;
      document.removeEventListener('visibilitychange', handleClockVisibility);
    }
  };
}

/** Ticks at the cutoff boundary and whenever the tab becomes visible again. */
export function useDeliveryNow(): Date {
  return useSyncExternalStore(
    subscribeSharedClock,
    () => sharedNow,
    () => sharedNow,
  );
}

/** `t()` wrapper typed for the pure delivery formatters. */
export function useDeliveryTranslate(): DeliveryTranslate {
  const { t } = useTranslation();
  return useCallback(
    (key: string, params?: Record<string, string | number>) =>
      params ? String(t(key, params)) : String(t(key)),
    [t],
  );
}

export type DeliveryContext = {
  settings: Partial<StoreSettings>;
  deliverySettings: DeliverySettings;
  methods: ShippingMethodConfig[];
  region: string;
  setRegion: (region: string) => void;
  now: Date;
};

export function useDeliveryContext(): DeliveryContext {
  const { data: settings } = useStoreSettings();
  const now = useDeliveryNow();
  const [region, setRegionState] = useState<string>(readStoredRegion);

  const setRegion = useCallback((next: string) => {
    setRegionState(next);
    persistDeliveryRegion(next);
  }, []);

  return useMemo(
    () => ({
      settings: settings ?? {},
      deliverySettings: resolveDeliverySettings(settings),
      methods: (settings?.shippingMethods ?? DEFAULT_SHIPPING_METHODS).filter(
        (method) => method.enabled !== false,
      ),
      region,
      setRegion,
      now,
    }),
    [settings, region, setRegion, now],
  );
}

export function useDeliveryMethodConfig(
  methodId: ShippingMethod,
  settings?: Partial<StoreSettings> | null,
): ShippingMethodConfig {
  return useMemo(
    () => resolveShippingMethodConfig(methodId, settings),
    [methodId, settings],
  );
}

/**
 * The single estimate for a product in the current region/method.
 * Recomputes on quantity, region, method or cutoff change.
 */
export function useProductDeliveryEstimate(
  product: DeliveryProductInput | null | undefined,
  quantity = 1,
  methodId?: ShippingMethod | null,
): DeliveryEstimate | null {
  const { settings, region, now } = useDeliveryContext();
  const resolvedMethod: ShippingMethod = methodId ?? resolveMethodForRegion(region);

  return useMemo(() => {
    if (!product) return null;
    return estimateDelivery(
      product,
      Math.max(1, quantity),
      resolveShippingMethodConfig(resolvedMethod, settings),
      region,
      now,
      settings,
    );
  }, [product, quantity, resolvedMethod, region, now, settings]);
}

export type CartDeliveryLine = {
  product: DeliveryProductInput;
  quantity: number;
};

/**
 * Cart/checkout level promise = the slowest line, matching what createOrder
 * stores on the order record.
 */
export function useCartDeliveryEstimate(
  lines: CartDeliveryLine[],
  methodId?: ShippingMethod | null,
): DeliveryEstimate | null {
  const { settings, region, now } = useDeliveryContext();
  const resolvedMethod: ShippingMethod = methodId ?? resolveMethodForRegion(region);

  return useMemo(() => {
    return estimateCartDelivery(
      lines,
      resolveShippingMethodConfig(resolvedMethod, settings),
      region,
      now,
      settings,
    );
  }, [lines, resolvedMethod, region, now, settings]);
}

export function useDeliveryLanguage(): Locale {
  return useUiStore((s) => s.lang) as Locale;
}

export function useDeliveryLabel(
  estimate: DeliveryEstimate | null,
): string {
  const translate = useDeliveryTranslate();
  const lang = useDeliveryLanguage();
  return useMemo(
    () => (estimate ? formatDeliveryLabel(estimate, translate, lang) : ''),
    [estimate, translate, lang],
  );
}

/** The bare window ("5–7 days") for sentences such as "Order anyway (5–7 days)". */
export function useDeliveryRangeLabel(estimate: DeliveryEstimate | null): string {
  const translate = useDeliveryTranslate();
  const lang = useDeliveryLanguage();
  return useMemo(
    () => (estimate ? formatDeliveryRangeLabel(estimate, translate, lang) : ''),
    [estimate, translate, lang],
  );
}

export function usePromisedLabel(
  promise: { minDate?: string; maxDate?: string; mode?: DeliveryEstimate['mode'] } | null,
): string {
  const translate = useDeliveryTranslate();
  const lang = useDeliveryLanguage();
  const { settings, now } = useDeliveryContext();
  return useMemo(() => {
    if (!promise?.minDate || !promise.maxDate) return '';
    return formatPromisedLabel(
      { minDate: promise.minDate, maxDate: promise.maxDate, mode: promise.mode },
      translate,
      lang,
      now,
      settings,
    );
  }, [promise, translate, lang, now, settings]);
}
