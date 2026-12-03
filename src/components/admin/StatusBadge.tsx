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
  new: 'border-emerald-100 bg-emerald-50 text-emerald-800',
  confirmed: 'border-status-info/25 bg-status-info/10 text-lumex-info-text',
  packed: 'border-status-warning/25 bg-status-warning/15 text-lumex-warning-text',
  shipped: 'border-status-warning/25 bg-status-warning/15 text-lumex-warning-text',
  delivered: 'border-emerald-100 bg-emerald-100 text-emerald-800',
  cancelled: 'border-status-danger/25 bg-status-danger/10 text-lumex-error-text',
  returned: 'border-border-subtle bg-surface-muted text-ink-muted',
};

const DOT_COLORS: Record<OrderStatus, string> = {
  new: 'bg-emerald-600',
  confirmed: 'bg-status-info',
  packed: 'bg-status-warning',
  shipped: 'bg-status-warning',
  delivered: 'bg-emerald-700',
  cancelled: 'bg-status-danger',
  returned: 'bg-ink-subtle',
};

export function StatusBadge({ status, dot = false, className }: StatusBadgeProps) {
  const lang = useUiStore((s) => s.lang) as Locale;
  const cfg = ORDER_STATUSES[status] ?? ORDER_STATUSES.new;

  return (
    <Badge
      variant="outline"
      className={cn(
        'gap-1.5 rounded-full border text-caption font-semibold whitespace-nowrap',
        BADGE_CLASSES[status] ?? BADGE_CLASSES.new,
        className,
      )}
    >
      {dot && (
        <span
          aria-hidden="true"
          className={cn('size-1.5 shrink-0 rounded-full', DOT_COLORS[status] ?? 'bg-emerald-600')}
        />
      )}
      <span>{getLocalized(cfg.label, lang)}</span>
    </Badge>
  );
}
