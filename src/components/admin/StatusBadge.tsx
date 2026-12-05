import { ORDER_STATUSES } from '../../lib/constants';
import { getLocalized } from '../../lib/utils';
import type { Locale, OrderStatus } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { ORDER_STATUS_TONES, StatusPill } from './StatusPill';

type StatusBadgeProps = {
  status: OrderStatus;
  dot?: boolean;
  className?: string;
};

export function StatusBadge({ status, dot = false, className }: StatusBadgeProps) {
  const lang = useUiStore((s) => s.lang) as Locale;
  const cfg = ORDER_STATUSES[status] ?? ORDER_STATUSES.new;

  return (
    <StatusPill
      tone={ORDER_STATUS_TONES[status] ?? 'emerald'}
      dot={dot}
      className={className}
    >
      {getLocalized(cfg.label, lang)}
    </StatusPill>
  );
}

