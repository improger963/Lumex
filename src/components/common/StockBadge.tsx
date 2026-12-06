import { useTranslation } from 'react-i18next';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { cn } from '../../lib/utils';
import { getStockStatusTone, StatusPill } from '../admin/StatusPill';

type StockBadgeProps = {
  stock: number;
  threshold?: number;
  className?: string;
};

export function StockBadge({ stock, threshold, className }: StockBadgeProps) {
  const { t } = useTranslation();
  const { data: settings } = useStoreSettings();
  const effectiveThreshold = threshold ?? settings?.defaultLowStockThreshold ?? 3;

  const tone = getStockStatusTone(stock, effectiveThreshold);

  const label =
    stock <= 0
      ? t('product.outOfStock')
      : stock <= effectiveThreshold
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

