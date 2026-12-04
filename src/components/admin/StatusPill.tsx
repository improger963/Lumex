import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/utils';
import { Badge } from '../ui/badge';

export type StatusPillTone =
  | 'emerald'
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
  emerald: 'border-emerald-100 bg-emerald-50 text-emerald-800',
  success: 'border-emerald-100 bg-emerald-100 text-emerald-800',
  warning: 'border-status-warning/25 bg-status-warning/15 text-lumex-warning-text',
  danger: 'border-status-danger/25 bg-status-danger/10 text-lumex-error-text',
  info: 'border-status-info/25 bg-status-info/10 text-lumex-info-text',
  neutral: 'border-border-subtle bg-surface-muted text-ink-muted',
};

const DOT_CLASSES: Record<StatusPillTone, string> = {
  emerald: 'bg-emerald-600',
  success: 'bg-emerald-700',
  warning: 'bg-status-warning',
  danger: 'bg-status-danger',
  info: 'bg-status-info',
  neutral: 'bg-ink-subtle',
};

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
        'gap-1.5 rounded-full border text-caption font-semibold whitespace-nowrap',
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

