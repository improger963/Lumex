import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/utils';
import type { OrderStatus, PaymentStatus } from '../../services/types';
import { Badge } from '../ui/badge';

export type StatusPillTone =
  | 'lime'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'neutral';

type StatusPillProps = Omit<ComponentProps<typeof Badge>, 'variant' | 'children'> & {
  tone?: StatusPillTone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
};

const TONE_CLASSES: Record<StatusPillTone, string> = {
  lime: 'border-lime-200 bg-lime-50 text-lime-700',
  success: 'border-status-success/20 bg-status-success-soft text-status-success',
  warning: 'border-status-warning/25 bg-status-warning-soft text-lumex-warning-text',
  danger: 'border-status-danger/25 bg-status-danger-soft text-lumex-error-text',
  info: 'border-status-info/25 bg-status-info-soft text-lumex-info-text',
  neutral: 'border-border-subtle bg-surface-muted text-ink-muted',
};

const DOT_CLASSES: Record<StatusPillTone, string> = {
  lime: 'bg-lime-600',
  success: 'bg-status-success',
  warning: 'bg-status-warning',
  danger: 'bg-status-danger',
  info: 'bg-status-info',
  neutral: 'bg-ink-subtle',
};

export const ORDER_STATUS_TONES: Record<OrderStatus, StatusPillTone> = {
  new: 'lime',
  confirmed: 'info',
  packed: 'warning',
  shipped: 'warning',
  delivered: 'success',
  cancelled: 'danger',
  returned: 'neutral',
};

export const PAYMENT_STATUS_TONES: Record<PaymentStatus, StatusPillTone> = {
  unpaid: 'warning',
  paid: 'success',
  refunded: 'neutral',
};

export function getPaymentStatusTone(status?: PaymentStatus | null): StatusPillTone {
  return PAYMENT_STATUS_TONES[status ?? 'unpaid'] ?? 'neutral';
}

export function getStockStatusTone(stock: number, threshold = 3): StatusPillTone {
  if (stock <= 0) return 'neutral';
  if (stock <= threshold) return 'warning';
  return 'lime';
}

export function getDeliveryModeTone(mode: string | undefined, maxDays: number): StatusPillTone {
  if (mode === 'discontinued') return 'neutral';
  if (mode === 'on_order' || mode === 'out_of_stock') return 'warning';
  if (maxDays <= 1) return 'lime';
  if (maxDays <= 3) return 'info';
  return 'neutral';
}

export function getReviewStatusTone(status?: string): StatusPillTone {
  if (status === 'approved' || status === 'published') return 'success';
  if (status === 'rejected' || status === 'hidden') return 'danger';
  return 'warning';
}

export function getChatStatusTone(status?: string): StatusPillTone {
  if (status === 'closed' || status === 'resolved') return 'neutral';
  if (status === 'waiting' || status === 'pending' || status === 'waiting_admin') return 'warning';
  return 'lime';
}

export function StatusPill({
  tone = 'neutral',
  dot = false,
  children,
  className,
  ...props
}: StatusPillProps) {
  return (
    <Badge
      variant="outline"
      className={cn(
        'h-auto min-h-6 gap-1.5 rounded-small border px-2 py-0.5 text-caption font-medium whitespace-nowrap',
        TONE_CLASSES[tone],
        className,
      )}
      {...props}
    >
      {dot && (
        <span
          aria-hidden="true"
          className={cn('size-1.5 shrink-0 rounded-full', DOT_CLASSES[tone])}
        />
      )}
      <span>{children}</span>
    </Badge>
  );
}
