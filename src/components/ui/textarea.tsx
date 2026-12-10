import * as React from 'react';
import { cn } from '../../lib/utils';

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  error?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, error, ...props }, ref) => {
    return (
      <textarea
        ref={ref}
        data-slot="textarea"
        aria-invalid={error || undefined}
        className={cn(
          'flex min-h-[104px] w-full rounded-control border border-border-default bg-surface px-4 py-3 text-base text-ink transition-[border-color,box-shadow] duration-(--motion-button) motion-reduce:transition-none placeholder:text-ink-muted hover:border-ink-muted focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/25 disabled:cursor-not-allowed disabled:bg-surface-soft disabled:opacity-50',
          error && 'border-status-danger focus-visible:border-status-danger focus-visible:ring-status-danger/25',
          className,
        )}
        {...props}
      />
    );
  },
);
Textarea.displayName = 'Textarea';
