import * as React from 'react';
import { cn } from '@/src/lib/utils';

function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      className={cn('lumex-shimmer rounded-control bg-surface-muted', className)}
      {...props}
    />
  );
}

export { Skeleton };
