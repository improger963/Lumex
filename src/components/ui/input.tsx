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
        className={cn(
          'flex h-11 w-full rounded-md border border-lumex-mist bg-white px-3.5 py-2 text-small text-lumex-graphite shadow-soft transition-colors file:border-0 file:bg-transparent file:text-small file:font-medium placeholder:text-lumex-silver focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-amber focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
          error && 'border-lumex-error focus-visible:ring-lumex-error',
          className,
        )}
        {...props}
      />
    );
  },
);
Input.displayName = 'Input';
