import * as React from 'react';
import { cn } from '@/src/lib/utils';

function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn('lumex-shimmer rounded-small bg-surface-soft motion-reduce:animate-none', className)}
      {...props}
    />
  );
}

export { Skeleton };
