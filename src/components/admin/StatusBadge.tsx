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

const BADGE_CLASSES: Record<OrderStatus, string> = {
  new: 'border-emerald-600/30 bg-emerald-50 text-emerald-700',
  confirmed: 'border-status-info/30 bg-status-info/10 text-status-info',
  packed: 'border-accent-brass/40 bg-accent-brass-soft text-ink',
  shipped: 'border-accent-brass/35 bg-accent-brass-soft text-status-warning',
  delivered: 'border-status-success/30 bg-status-success/10 text-status-success',
  cancelled: 'border-status-danger/30 bg-status-danger/10 text-status-danger',
  returned: 'border-status-warning/35 bg-status-warning/10 text-status-warning',
};

const DOT_COLORS: Record<OrderStatus, string> = {
  new: 'bg-emerald-600',
  confirmed: 'bg-status-info',
  packed: 'bg-accent-brass',
  shipped: 'bg-status-warning',
  delivered: 'bg-status-success',
  cancelled: 'bg-status-danger',
  returned: 'bg-status-warning',
};

export function StatusBadge({ status, dot = false, className }: StatusBadgeProps) {
  const lang = useUiStore((s) => s.lang) as Locale;
  const cfg = ORDER_STATUSES[status] ?? ORDER_STATUSES.new;

  return (
    <Badge
      variant="outline"
      className={cn(
        'gap-1.5 rounded-xs border text-caption font-medium whitespace-nowrap',
        BADGE_CLASSES[status] ?? BADGE_CLASSES.new,
        className,
      )}
    >
      {dot && (
        <span
          aria-hidden="true"
          className={cn('size-1.5 shrink-0 rounded-xs', DOT_COLORS[status] ?? 'bg-emerald-600')}
        />
      )}
      <span>{getLocalized(cfg.label, lang)}</span>
    </Badge>
  );
}
