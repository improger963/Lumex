import * as React from 'react';
import { cn } from '../../lib/utils';

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  error?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, error, ...props }, ref) => {
    return (
      <input
        type={type}
        ref={ref}
        aria-invalid={error || undefined}
        className={cn(
          'flex h-11 min-h-11 w-full rounded-control border border-border-strong bg-surface px-3.5 py-2 text-base text-ink shadow-1 transition-colors file:border-0 file:bg-transparent file:text-small file:font-medium placeholder:text-ink-subtle hover:border-ink-muted focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/25 disabled:cursor-not-allowed disabled:opacity-50 md:text-small',
          error && 'border-status-danger focus-visible:border-status-danger focus-visible:ring-status-danger/25',
          className,
        )}
        {...props}
      />
    );
  },
);
Input.displayName = 'Input';
