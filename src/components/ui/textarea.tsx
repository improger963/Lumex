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
        className={cn(
          'flex min-h-[104px] w-full rounded-xs border border-alabaster-300 bg-alabaster-50 px-3.5 py-2.5 text-small text-ink shadow-1 transition-colors placeholder:text-ink-subtle hover:border-ink-muted focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-50',
          error && 'border-status-danger focus-visible:border-status-danger focus-visible:ring-status-danger/30',
          className,
        )}
        {...props}
      />
    );
  },
);
Textarea.displayName = 'Textarea';
