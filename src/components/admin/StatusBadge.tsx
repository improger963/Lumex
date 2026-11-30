import { ORDER_STATUSES } from '../../lib/constants';
import { cn, getLocalized } from '../../lib/utils';
import type { Locale, OrderStatus } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { Badge } from '../ui/badge';

type StatusBadgeProps = {
  status: OrderStatus;
  className?: string;
};

export function StatusBadge({ status, className }: StatusBadgeProps) {
  const lang = useUiStore((s) => s.lang) as Locale;
  const cfg = ORDER_STATUSES[status] ?? ORDER_STATUSES.new;

  return (
    <Badge
      variant="outline"
      className={cn('border whitespace-nowrap', cfg.colorClass, className)}
    >
      {getLocalized(cfg.label, lang)}
    </Badge>
  );
}
