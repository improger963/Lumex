import { Truck } from 'lucide-react';
import { useDeliveryLabel, useProductDeliveryEstimate } from '../../hooks/useDelivery';
import { cn } from '../../lib/utils';
import type {
  DeliveryEstimate,
  DeliveryProductInput,
  ShippingMethod,
} from '../../services/types';
import { StatusPill, type StatusPillTone } from '../admin/StatusPill';

type DeliveryChipViewProps = {
  estimate: DeliveryEstimate | null;
  /** `pill` for cards, `inline` for dense rows (list card, cart line). */
  variant?: 'pill' | 'inline';
  className?: string;
};

/**
 * Tone follows the delivery mode: a same-day/next-day promise stays quiet so a
 * grid of cards never turns into a wall of colour, while pre-orders and missing
 * stock get an amber pill the shopper can scan instantly.
 */
function toneForMode(mode: string | undefined, maxDays: number): StatusPillTone {
  if (mode === 'discontinued') return 'neutral';
  if (mode === 'on_order' || mode === 'out_of_stock') return 'warning';
  if (maxDays <= 1) return 'emerald';
  if (maxDays <= 3) return 'info';
  return 'neutral';
}

/** Renders an already-computed estimate — share one estimate per card. */
export function DeliveryChipView({
  estimate,
  variant = 'pill',
  className,
}: DeliveryChipViewProps) {
  const label = useDeliveryLabel(estimate);

  if (!estimate || !label) return null;

  return (
    <StatusPill
      tone={toneForMode(estimate.mode, estimate.maxDays)}
      data-testid="delivery-chip"
      className={cn(
        'max-w-full border px-2 py-0.5 font-sans text-[11px] leading-tight sm:text-caption',
        variant === 'inline' && 'px-1.5 py-0 text-[11px]',
        !estimate.available && 'opacity-80',
        className,
      )}
      title={label}
    >
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <Truck aria-hidden="true" className="size-3 shrink-0" />
        <span className="truncate">{label}</span>
      </span>
    </StatusPill>
  );
}

type DeliveryChipProps = {
  product: DeliveryProductInput;
  quantity?: number;
  methodId?: ShippingMethod | null;
  variant?: 'pill' | 'inline';
  className?: string;
};

/** Self-contained chip for places that only need the label. */
export function DeliveryChip({
  product,
  quantity = 1,
  methodId,
  variant = 'pill',
  className,
}: DeliveryChipProps) {
  const estimate = useProductDeliveryEstimate(product, quantity, methodId);
  return (
    <DeliveryChipView
      estimate={estimate}
      variant={variant}
      className={className}
    />
  );
}
