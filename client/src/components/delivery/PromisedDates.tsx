import { formatDeliveryDate } from '../../lib/delivery';
import { cn } from '../../lib/utils';
import type { Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

type PromisedDatesProps = {
  minDate?: string;
  maxDate?: string;
  className?: string;
};

/**
 * The promised window as real dates (`Mon 12 Oct – Wed 14 Oct`).
 *
 * This is a pure formatter over the frozen `promisedMinDate` / `promisedMaxDate`
 * keys — it never recomputes an estimate, so a past order cannot drift when
 * shipping rules change later. Cart and checkout pass the live estimate's own
 * dates, which are the ones `createOrder()` freezes on placement.
 */
export function PromisedDates({ minDate, maxDate, className }: PromisedDatesProps) {
  const lang = useUiStore((s) => s.lang) as Locale;

  if (!minDate || !maxDate) return null;

  const text =
    minDate === maxDate
      ? formatDeliveryDate(minDate, lang)
      : `${formatDeliveryDate(minDate, lang)} – ${formatDeliveryDate(maxDate, lang)}`;

  return (
    <span
      data-testid="promised-dates"
      className={cn('text-caption tabular-nums text-ink-muted', className)}
    >
      {text}
    </span>
  );
}
