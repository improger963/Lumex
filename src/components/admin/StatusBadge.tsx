import { ORDER_STATUSES } from '../../lib/constants';
import { cn, getLocalized } from '../../lib/utils';
import type { Locale, OrderStatus } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { Badge } from '../ui/badge';

type StatusBadgeProps = {
  status: OrderStatus;
  dot?: boolean;
  className?: string;
};

const DOT_COLORS: Record<OrderStatus, string> = {
  new: 'bg-lumex-mint-deep',
  confirmed: 'bg-lumex-info',
  shipped: 'bg-lumex-warning',
  delivered: 'bg-lumex-success',
  cancelled: 'bg-lumex-error',
};

export function StatusBadge({ status, dot = false, className }: StatusBadgeProps) {
  const lang = useUiStore((s) => s.lang) as Locale;
  const cfg = ORDER_STATUSES[status] ?? ORDER_STATUSES.new;

  return (
    <Badge
      variant="outline"
      className={cn(
        'gap-1.5 rounded-pill border text-caption font-medium whitespace-nowrap',
        cfg.colorClass,
        className,
      )}
    >
      {dot && (
        <span
          aria-hidden="true"
          className={cn('size-1.5 shrink-0 rounded-full', DOT_COLORS[status] ?? 'bg-lumex-mint-deep')}
        />
      )}
      <span>{getLocalized(cfg.label, lang)}</span>
    </Badge>
  );
}
