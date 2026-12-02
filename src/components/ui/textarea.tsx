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
          'flex min-h-[96px] w-full rounded-md border border-lumex-mist bg-card px-3.5 py-2.5 text-small text-lumex-graphite shadow-soft transition-colors placeholder:text-lumex-silver hover:border-lumex-silver focus-visible:border-lumex-mint-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint-deep/35 disabled:cursor-not-allowed disabled:opacity-50',
          error && 'border-lumex-error focus-visible:border-lumex-error focus-visible:ring-lumex-error/35',
          className,
        )}
        {...props}
      />
    );
  },
);
Textarea.displayName = 'Textarea';
