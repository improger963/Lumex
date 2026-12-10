import { Check } from 'lucide-react';
import { cn } from '../../lib/utils';

export type StepperStep = {
  id: string | number;
  label: string;
  done?: boolean;
};

export type StepperProps = {
  steps: StepperStep[];
  activeId: string | number;
  onStepClick?: (id: string | number) => void;
  ariaLabel: string;
  className?: string;
};

export function Stepper({
  steps,
  activeId,
  onStepClick,
  ariaLabel,
  className,
}: StepperProps) {
  return (
    <nav
      aria-label={ariaLabel}
      className={cn(
        'inline-flex w-fit max-w-full flex-wrap items-center gap-2 border-b border-border-default pb-3',
        className,
      )}
    >
      {steps.map((step, idx) => {
        const active = step.id === activeId;
        const done = Boolean(step.done);
        return (
          <div key={step.id} className="flex items-center gap-2">
            <button
              type="button"
              onClick={onStepClick ? () => onStepClick(step.id) : undefined}
              disabled={!onStepClick}
              aria-current={active ? 'step' : undefined}
              className={cn(
                'inline-flex min-h-11 items-center gap-2 rounded-control px-3 py-2 text-caption font-semibold transition-colors duration-(--motion-button) motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 [@media(pointer:coarse)]:min-h-11',
                active
                  ? 'bg-brand-800 text-white'
                  : done
                    ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    : 'text-ink-muted hover:text-ink',
                !onStepClick && 'cursor-default',
              )}
            >
              <span
                className={cn(
                  'inline-flex size-5 items-center justify-center rounded-full text-micro font-bold tabular-nums',
                  active ? 'bg-surface/20' : 'bg-surface-muted',
                )}
              >
                {done ? <Check className="size-3" aria-hidden="true" /> : idx + 1}
              </span>
              <span className="sr-only sm:not-sr-only">{step.label}</span>
            </button>
            {idx < steps.length - 1 && (
              <span className="h-px w-3 bg-border-subtle sm:w-4" aria-hidden="true" />
            )}
          </div>
        );
      })}
    </nav>
  );
}
