import { useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import { Minus, Plus } from 'lucide-react';
import { LUMEX_EASE, MOTION_DURATION, useLumexReducedMotion } from '../../lib/motion';
import { cn } from '../../lib/utils';

export type QuantityStepperProps = {
  value: number;
  min?: number;
  max?: number;
  disabled?: boolean;
  onChange: (next: number) => void;
  size?: 'sm' | 'md';
  decreaseLabel: string;
  increaseLabel: string;
  groupLabel?: string;
  valueTestId?: string;
  className?: string;
};

export function QuantityStepper({
  value,
  min = 1,
  max,
  disabled = false,
  onChange,
  size = 'md',
  decreaseLabel,
  increaseLabel,
  groupLabel,
  valueTestId,
  className,
}: QuantityStepperProps) {
  const prefersReduced = useLumexReducedMotion();
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
  }, []);

  const canDecrease = !disabled && value > min;
  const canIncrease = !disabled && (max === undefined || value < max);

  const containerHeight = size === 'sm' ? 'h-10 sm:h-9' : 'h-12';
  const btnSize =
    size === 'sm'
      ? 'size-9 sm:size-7 [@media(pointer:coarse)]:size-11'
      : 'size-10 [@media(pointer:coarse)]:size-11';
  const iconSize = size === 'sm' ? 'size-3.5 sm:size-3' : 'size-4';
  const valueWidth = size === 'sm' ? 'min-w-7 px-1' : 'min-w-10 px-2';

  return (
    <div
      data-testid="quantity-stepper"
      role="group"
      aria-label={groupLabel}
      className={cn(
        'inline-flex items-center gap-1 rounded-control border border-border-default bg-surface p-1 [@media(pointer:coarse)]:h-12',
        containerHeight,
        className,
      )}
    >
      <button
        type="button"
        disabled={!canDecrease}
        onClick={() => onChange(Math.max(min, value - 1))}
        aria-label={decreaseLabel}
        className={cn(
          'inline-flex items-center justify-center rounded-small text-ink transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:bg-surface-soft active:scale-90 disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100 motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600',
          btnSize,
        )}
      >
        <Minus className={iconSize} aria-hidden="true" />
      </button>
      <span
        data-testid={valueTestId}
        className={cn(
          'inline-flex items-center justify-center text-center text-small font-semibold text-ink tabular-nums select-none',
          valueWidth,
        )}
      >
        <motion.span
          key={value}
          initial={mountedRef.current && !prefersReduced ? { scale: 1.16 } : false}
          animate={{ scale: 1 }}
          transition={{
            duration: prefersReduced ? 0 : MOTION_DURATION.instant,
            ease: LUMEX_EASE,
          }}
        >
          {value}
        </motion.span>
      </span>
      <button
        type="button"
        disabled={!canIncrease}
        onClick={() => {
          const next = value + 1;
          onChange(max !== undefined ? Math.min(max, next) : next);
        }}
        aria-label={increaseLabel}
        className={cn(
          'inline-flex items-center justify-center rounded-small text-ink transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:bg-surface-soft active:scale-90 disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100 motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600',
          btnSize,
        )}
      >
        <Plus className={iconSize} aria-hidden="true" />
      </button>
    </div>
  );
}
