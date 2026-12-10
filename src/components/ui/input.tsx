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
        data-slot="input"
        ref={ref}
        aria-invalid={error || undefined}
        className={cn(
          'flex h-11 min-h-11 w-full rounded-control border border-border-default bg-surface px-4 py-2 text-base text-ink transition-[border-color,box-shadow] duration-(--motion-button) motion-reduce:transition-none file:border-0 file:bg-transparent file:text-small file:font-medium placeholder:text-ink-subtle hover:border-ink-muted focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/25 disabled:cursor-not-allowed disabled:bg-surface-soft disabled:opacity-50',
          error && 'border-status-danger focus-visible:border-status-danger focus-visible:ring-status-danger/25',
          className,
        )}
        {...props}
      />
    );
  },
);
Input.displayName = 'Input';
