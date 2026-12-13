import { Truck } from 'lucide-react';
import { useDeliveryLabel, useProductDeliveryEstimate } from '../../hooks/useDelivery';
import { cn } from '../../lib/utils';
import type {
  DeliveryEstimate,
  DeliveryProductInput,
  ShippingMethod,
} from '../../services/types';
import { getDeliveryModeTone, StatusPill } from '../admin/StatusPill';

type DeliveryChipViewProps = {
  estimate: DeliveryEstimate | null;
  /** `pill` for cards, `inline` for dense rows (list card, cart line). */
  variant?: 'pill' | 'inline' | 'card';
  className?: string;
};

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
      tone={getDeliveryModeTone(estimate.mode, estimate.maxDays)}
      data-testid="delivery-chip"
      className={cn(
        'max-w-full border px-2 py-1 font-sans text-micro leading-tight sm:text-caption',
        variant === 'inline' && 'px-2 py-0 text-micro',
        variant === 'card' && 'rounded-none border-0 bg-transparent p-0 text-caption font-medium leading-snug whitespace-normal [&>span]:min-w-0',
        !estimate.available && 'opacity-80',
        className,
      )}
      title={label}
    >
      <span className={cn('inline-flex min-w-0 gap-1', variant === 'card' ? 'items-start' : 'items-center')}>
        <Truck aria-hidden="true" className={cn('size-3 shrink-0', variant === 'card' && 'mt-0.5')} />
        <span className={variant === 'card' ? 'break-words' : 'truncate'}>{label}</span>
      </span>
    </StatusPill>
  );
}

type DeliveryChipProps = {
  product: DeliveryProductInput;
  quantity?: number;
  methodId?: ShippingMethod | null;
  variant?: 'pill' | 'inline' | 'card';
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
