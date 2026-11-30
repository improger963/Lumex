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
          'inline-flex items-center gap-2 text-small font-medium text-lumex-stone',
          className,
        )}
      >
        <span
          aria-hidden="true"
          className="size-2 shrink-0 rounded-pill bg-lumex-stone"
        />
        <span>{t('product.outOfStock')}</span>
      </span>
    );
  }

  if (stock <= 3) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-2 text-small font-medium text-lumex-graphite',
          className,
        )}
      >
        <span
          aria-hidden="true"
          className="size-2 shrink-0 rounded-pill bg-lumex-warning"
        />
        <span>{t('product.lowStock', { count: stock })}</span>
      </span>
    );
  }

  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 text-small font-medium text-lumex-graphite',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="size-2 shrink-0 rounded-pill bg-lumex-success"
      />
      <span>{t('product.inStock')}</span>
    </span>
  );
}
