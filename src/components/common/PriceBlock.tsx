import { cn } from '../../lib/utils';
import { Money } from './Money';

export type PriceBlockProps = {
  price: number;
  originalPrice?: number;
  discountPercent?: number;
  size?: 'sm' | 'md' | 'lg';
  layout?: 'row' | 'column';
  badgeTone?: 'emerald' | 'danger';
  align?: 'start' | 'end';
  className?: string;
};

export function PriceBlock({
  price,
  originalPrice,
  discountPercent = 0,
  size = 'md',
  layout = 'row',
  badgeTone = 'emerald',
  align = 'start',
  className,
}: PriceBlockProps) {
  const showOriginal = originalPrice !== undefined && originalPrice > price;
  const priceSizeClass =
    size === 'lg'
      ? 'text-price-lg text-ink'
      : size === 'sm'
        ? 'text-small font-bold text-ink'
        : 'text-price font-extrabold text-ink';
  const originalSizeClass =
    size === 'lg' ? 'text-body text-ink-muted' : 'text-caption text-ink-muted';

  return (
    <div
      className={cn(
        'flex flex-wrap',
        layout === 'column' ? 'flex-col gap-0.5' : 'items-baseline gap-2.5',
        align === 'end' && (layout === 'column' ? 'items-end' : 'justify-end'),
        className,
      )}
    >
      <Money amount={price} className={priceSizeClass} />
      {showOriginal && (
        <Money
          amount={originalPrice}
          className={cn(originalSizeClass, 'line-through')}
        />
      )}
      {discountPercent > 0 && (
        <span
          className={cn(
            'inline-flex items-center rounded-full border px-2.5 py-0.5 font-sans text-caption font-bold tabular-nums',
            badgeTone === 'danger'
              ? 'border-status-danger bg-status-danger text-white shadow-1'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800',
          )}
        >
          -{discountPercent}%
        </span>
      )}
    </div>
  );
}
