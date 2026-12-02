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
          'inline-flex items-center gap-2 font-mono text-caption uppercase tracking-wider text-ink-muted',
          className,
        )}
      >
        <span
          aria-hidden="true"
          className="size-2 shrink-0 rounded-xs bg-ink-subtle"
        />
        <span>{t('product.outOfStock')}</span>
      </span>
    );
  }

  if (stock <= 3) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-2 font-mono text-caption uppercase tracking-wider text-ink',
          className,
        )}
      >
        <span
          aria-hidden="true"
          className="size-2 shrink-0 rounded-xs bg-status-warning"
        />
        <span>{t('product.lowStock', { count: stock })}</span>
      </span>
    );
  }

  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 font-mono text-caption uppercase tracking-wider text-emerald-700',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="size-2 shrink-0 rounded-xs bg-status-success"
      />
      <span>{t('product.inStock')}</span>
    </span>
  );
}
