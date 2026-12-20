import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Clock, MapPin, Store, Truck } from 'lucide-react';
import {
  useDeliveryContext,
  useDeliveryLanguage,
  useDeliveryTranslate,
} from '../../hooks/useDelivery';
import {
  estimateDelivery,
  formatCountdownParts,
  formatDeliveryDate,
  formatDeliveryLabel,
  getCutoffCountdown,
  isPickupReadyToday,
  resolveMethodForRegion,
  resolveShippingMethodConfig,
} from '../../lib/delivery';
import { cn, formatAmd, getLocalized } from '../../lib/utils';
import type { PublicProduct, ShippingMethod } from '../../services/types';

type ProductDeliveryBlockProps = {
  product: PublicProduct;
  quantity: number;
  className?: string;
};

const METHOD_ORDER: ShippingMethod[] = [
  'yerevan_courier',
  'regions_courier',
  'pickup',
];

/**
 * Delivery block for the product page. Region and method are local state (the
 * region is remembered on the device); every row is computed with the same
 * `estimateDelivery` used by the catalog filter and by order placement.
 */
export function ProductDeliveryBlock({
  product,
  quantity,
  className,
}: ProductDeliveryBlockProps) {
  const { t } = useTranslation();
  const lang = useDeliveryLanguage();
  const translate = useDeliveryTranslate();
  const { settings, deliverySettings, methods, region, setRegion, now } =
    useDeliveryContext();
  const [methodId, setMethodId] = useState<ShippingMethod | null>(null);

  const autoMethod = resolveMethodForRegion(region);
  const availableMethods = useMemo(
    () =>
      METHOD_ORDER.map((id) => methods.find((m) => m.id === id)).filter(
        (m): m is NonNullable<typeof m> => Boolean(m && m.enabled !== false),
      ),
    [methods],
  );
  const activeMethodId =
    methodId && availableMethods.some((m) => m.id === methodId)
      ? methodId
      : autoMethod;

  // One honest estimate per method so every row shows its own date.
  const rows = useMemo(
    () =>
      availableMethods.map((method) => {
        const estimate = estimateDelivery(
          product,
          quantity,
          resolveShippingMethodConfig(method, settings),
          region,
          now,
          settings,
        );
        return {
          method,
          estimate,
          label: formatDeliveryLabel(estimate, translate, lang),
        };
      }),
    [availableMethods, product, quantity, region, now, settings, translate, lang],
  );

  const activeRow =
    rows.find((row) => row.method.id === activeMethodId) ?? rows[0];
  const activeEstimate = activeRow?.estimate ?? null;
  const activeLabel = activeRow?.label ?? '';

  const pickupReady = isPickupReadyToday(product, now, settings);
  const pickupDisabled = product.pickupReady === false;
  const regions = (settings.regions ?? []).filter((zone) => zone.enabled !== false);

  // BUG-013: the cutoff lives only in the delivery schedule block — the
  // per-method mirror was removed as a redundant field.
  const countdown = getCutoffCountdown(now, deliverySettings);
  const countdownParts = formatCountdownParts(countdown.minutesLeft);
  const cutoffClock = minutesToClock(deliverySettings.cutoffTime);

  const notice =
    product.availabilityType === 'discontinued'
      ? t('delivery.product.discontinuedNotice')
      : activeEstimate && !activeEstimate.available
        ? t('delivery.product.outOfStockNotice')
        : activeEstimate && activeEstimate.mode === 'on_order'
          ? t('delivery.product.onOrderNotice')
          : null;

  const handleRegionChange = (nextRegion: string) => {
    // A new region re-derives the courier, so a manual pick no longer applies.
    setMethodId(null);
    setRegion(nextRegion);
  };

  return (
    <section
      aria-label={t('delivery.product.title')}
      data-testid="product-delivery-block"
      className={cn(
        'space-y-3 rounded-control border border-border-subtle bg-surface-muted/60 p-4',
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Truck className="size-4 shrink-0 text-lime-700" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-small font-semibold text-ink">
              {t('delivery.product.title')}
            </p>
            <p
              className="break-words text-caption text-ink-muted"
              data-testid="product-delivery-summary"
            >
              {activeLabel}
            </p>
          </div>
        </div>
        <span className="shrink-0 text-caption text-ink-muted">
          {t('delivery.product.zonedNote')}
        </span>
      </div>

      {regions.length > 0 && (
        <div className="flex flex-col gap-2">
          <label
            htmlFor="product-delivery-region"
            className="inline-flex items-center gap-2 text-caption font-medium text-ink-muted"
          >
            <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
            {t('delivery.product.regionLabel')}
          </label>
          <select
            id="product-delivery-region"
            value={region}
            onChange={(event) => handleRegionChange(event.target.value)}
            data-testid="product-delivery-region"
            className="h-11 w-full min-w-0 rounded-control border border-border-strong bg-surface px-3 text-base text-ink shadow-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/25"
          >
            {regions.map((reg) => (
              <option key={reg.id} value={reg.id}>
                {getLocalized(reg.name, lang)}
              </option>
            ))}
          </select>
        </div>
      )}

      <div
        className="space-y-2"
        role="radiogroup"
        aria-label={t('delivery.product.methodLabel')}
      >
        {rows.map(({ method, estimate, label }) => {
          const selected = method.id === activeMethodId;
          const disabled =
            !estimate.available ||
            (method.id === 'pickup' && pickupDisabled);
          return (
            <button
              key={method.id}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              onClick={() => setMethodId(method.id)}
              data-testid={`product-delivery-method-${method.id}`}
              className={cn(
                'flex min-h-11 w-full items-center justify-between gap-3 rounded-control border px-3 py-2 text-left transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700',
                selected
                  ? 'border-lime-700 bg-lime-50/70'
                  : 'border-border-subtle bg-surface hover:border-border-strong',
                disabled && 'cursor-not-allowed opacity-50',
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                {method.id === 'pickup' ? (
                  <Store
                    className="size-4 shrink-0 text-ink-muted"
                    aria-hidden="true"
                  />
                ) : (
                  <Truck
                    className="size-4 shrink-0 text-ink-muted"
                    aria-hidden="true"
                  />
                )}
                <span className="min-w-0">
                  <span className="block break-words text-small font-medium text-ink">
                    {t(`delivery.method.${method.id}`)}
                  </span>
                  <span className="block break-words text-caption text-ink-muted">
                    {label}
                  </span>
                </span>
              </span>
              <span className="shrink-0 text-caption font-semibold text-ink tabular-nums">
                {method.cost > 0
                  ? formatAmd(method.cost)
                  : t('checkout.summary.free')}
              </span>
            </button>
          );
        })}
      </div>

      <div className="space-y-1 text-caption text-ink-muted">
        {pickupReady && (
          <p className="inline-flex items-center gap-2 font-medium text-lime-700">
            <Store className="size-3.5 shrink-0" aria-hidden="true" />
            {t('delivery.product.pickupReadyToday')}
          </p>
        )}
        {activeEstimate && countdown.active && (
          <p className="inline-flex items-center gap-2" data-testid="cutoff-hint">
            <Clock className="size-3.5 shrink-0" aria-hidden="true" />
            <span>
              {t('delivery.product.cutoffHint', {
                time: cutoffClock,
                date: formatDeliveryDate(activeEstimate.minDate, lang),
              })}
              {' · '}
              {t('delivery.product.cutoffCountdown', {
                hours: countdownParts.hours,
                minutes: countdownParts.minutes,
              })}
            </span>
          </p>
        )}
        {activeEstimate &&
          !countdown.active &&
          activeEstimate.mode === 'in_stock' && (
            <p>{t('delivery.product.cutoffPassed')}</p>
          )}
        {notice && (
          <p
            className={cn(
              'font-medium',
              activeEstimate?.mode === 'on_order' || !activeEstimate?.available
                ? 'text-lumex-warning-text'
                : 'text-ink-muted',
            )}
          >
            {notice}
          </p>
        )}
        {product.stock > 0 && product.stock <= 5 && (
          <p className="font-medium text-lumex-warning-text">
            {t('delivery.product.onlyLeft', { count: product.stock })}
          </p>
        )}
      </div>
    </section>
  );
}

/** '17:00' -> '17:00', '9:5' -> '09:05' (settings are free-text today). */
function minutesToClock(value: string | undefined): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec((value ?? '').trim());
  if (!match) return value ?? '17:00';
  const hours = Math.min(23, Number(match[1]));
  const minutes = Math.min(59, Number(match[2]));
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}
