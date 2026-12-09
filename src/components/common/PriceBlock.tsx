import { cn } from '../../lib/utils';
import { Money } from './Money';

export type PriceBlockProps = {
  price: number;
  originalPrice?: number;
  discountPercent?: number;
  unitLabel?: string;
  size?: 'sm' | 'md' | 'lg' | 'card' | 'detail';
  layout?: 'row' | 'column';
  badgeTone?: 'emerald' | 'danger';
  align?: 'start' | 'end';
  className?: string;
};

export function PriceBlock({
  price,
  originalPrice,
  discountPercent = 0,
  unitLabel,
  size = 'md',
  layout = 'row',
  badgeTone = 'emerald',
  align = 'start',
  className,
}: PriceBlockProps) {
  const showOriginal = originalPrice !== undefined && originalPrice > price;
  const priceSizeClass =
    size === 'detail'
      ? 'text-price-detail text-ink whitespace-nowrap'
      : size === 'card'
        ? 'text-price text-ink whitespace-nowrap'
        : size === 'lg'
          ? 'text-price-lg text-ink whitespace-nowrap'
          : size === 'sm'
            ? 'text-small font-bold text-ink whitespace-nowrap'
            : 'text-price font-extrabold text-ink whitespace-nowrap';
  const originalSizeClass =
    size === 'lg'
      ? 'text-body text-ink-muted whitespace-nowrap'
      : 'text-caption text-ink-muted whitespace-nowrap';

  return (
    <div
      data-testid="price-block"
      data-price={Math.round(price)}
      data-original-price={originalPrice !== undefined ? Math.round(originalPrice) : undefined}
      data-discount-percent={discountPercent}
      className={cn(
        'flex min-w-0 flex-wrap tabular-nums',
        layout === 'column' ? 'flex-col gap-1' : 'items-baseline gap-2',
        align === 'end' && (layout === 'column' ? 'items-end' : 'justify-end'),
        className,
      )}
    >
      <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
        <Money amount={price} className={priceSizeClass} />
        {unitLabel && (
          <span className="text-caption font-medium text-ink-muted">{unitLabel}</span>
        )}
      </span>
      {showOriginal && (
        <Money
          amount={originalPrice}
          className={cn(originalSizeClass, 'line-through')}
        />
      )}
      {discountPercent > 0 && (
        <span
          className={cn(
            'inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0 font-sans text-caption font-bold tabular-nums',
            badgeTone === 'danger'
              ? 'border-status-danger/20 bg-status-danger-soft text-status-danger'
              : 'border-champagne-300 bg-champagne-100 text-ink',
          )}
        >
          -{discountPercent}%
        </span>
      )}
    </div>
  );
}
