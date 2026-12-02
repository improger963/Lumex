import * as React from 'react';
import { cn } from '@/src/lib/utils';

function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      className={cn('lumex-shimmer rounded-xs bg-alabaster-100', className)}
      {...props}
    />
  );
}

export { Skeleton };
