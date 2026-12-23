import { useId, type ReactNode } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { SelectionIndicator } from '../../components/common/MotionPrimitives';
import { cn } from '../../lib/utils';

/**
 * Phase 03 — the layout primitives the order-detail panels and the sales
 * report share. They moved out of `finance/shared` when the accounting console
 * retired, because nothing about them is finance-specific.
 */

export function SectionCard({
  title,
  hint,
  actions,
  children,
  className,
  contentClassName,
  id,
}: {
  title: string;
  hint?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
  id?: string;
}) {
  return (
    <Card id={id} className={cn('min-w-0 scroll-mt-[calc(var(--lumex-header-offset,96px)+0.5rem)]', className)}>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-4">
        <div className="min-w-0 space-y-1">
          <CardTitle className="break-words">{title}</CardTitle>
          {hint && <p className="text-caption text-ink-muted">{hint}</p>}
        </div>
        {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div>}
      </CardHeader>
      <CardContent className={cn('min-w-0 p-4 pt-2 sm:p-6 sm:pt-2', contentClassName)}>
        {children}
      </CardContent>
    </Card>
  );
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  ariaLabel,
  className,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  const indicatorId = useId();
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        'inline-flex max-w-full flex-wrap gap-1 rounded-control border border-border-subtle bg-surface p-1 shadow-1',
        className,
      )}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={selected}
            className={cn(
              'relative min-h-11 max-w-full rounded-control px-3 py-2 text-small font-semibold transition-colors duration-(--motion-button) active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none',
              selected
                ? 'text-graphite-900'
                : 'text-ink-muted hover:text-ink',
            )}
          >
            {selected && (
              <SelectionIndicator
                layoutId={`segmented-${indicatorId}`}
                className="absolute inset-0 rounded-control bg-lime-400 shadow-1"
              />
            )}
            <span className="relative z-10">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function EmptyMessage({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-small text-ink-muted">{children}</p>;
}
