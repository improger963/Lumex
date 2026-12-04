import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/utils';
import { StatusPill, type StatusPillTone } from '../admin/StatusPill';

type StockBadgeProps = {
  stock: number;
  className?: string;
};

export function StockBadge({ stock, className }: StockBadgeProps) {
  const { t } = useTranslation();

  const tone: StatusPillTone =
    stock <= 0 ? 'neutral' : stock <= 3 ? 'warning' : 'emerald';

  const label =
    stock <= 0
      ? t('product.outOfStock')
      : stock <= 3
        ? t('product.lowStock', { count: stock })
        : t('product.inStock');

  return (
    <StatusPill
      tone={tone}
      dot
      className={cn('gap-2 px-3 py-1 font-sans', className)}
    >
      {label}
    </StatusPill>
  );
}

