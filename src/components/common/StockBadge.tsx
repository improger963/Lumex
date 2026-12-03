import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/utils';

type StockBadgeProps = {
  stock: number;
  className?: string;
};

export function StockBadge({ stock, className }: StockBadgeProps) {
  const { t } = useTranslation();

  if (stock <= 0) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-2 rounded-full border border-border-subtle bg-surface-muted px-3 py-1 font-sans text-caption font-semibold text-ink-muted',
          className,
        )}
      >
        <span
          aria-hidden="true"
          className="size-2 shrink-0 rounded-full bg-ink-subtle"
        />
        <span>{t('product.outOfStock')}</span>
      </span>
    );
  }

  if (stock <= 3) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-2 rounded-full border border-status-warning/25 bg-status-warning/15 px-3 py-1 font-sans text-caption font-semibold text-lumex-warning-text',
          className,
        )}
      >
        <span
          aria-hidden="true"
          className="size-2 shrink-0 rounded-full bg-status-warning"
        />
        <span>{t('product.lowStock', { count: stock })}</span>
      </span>
    );
  }

  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1 font-sans text-caption font-semibold text-emerald-800',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="size-2 shrink-0 rounded-full bg-emerald-600"
      />
      <span>{t('product.inStock')}</span>
    </span>
  );
}
