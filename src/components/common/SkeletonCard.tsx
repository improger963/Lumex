import React from 'react';
import { cn } from '../../lib/utils';
import { Skeleton } from '../ui/skeleton';

export type SkeletonCardProps = {
  className?: string;
  style?: React.CSSProperties;
};

export const SkeletonCard: React.FC<SkeletonCardProps> = ({
  className,
  style,
}) => {
  return (
    <div
      style={style}
      aria-hidden="true"
      className={cn(
        'flex h-full min-w-0 flex-col overflow-hidden rounded-card border border-border-subtle bg-surface shadow-1',
        className,
      )}
    >
      <Skeleton className="aspect-square w-full rounded-none lumex-shimmer" />
      <div className="flex flex-1 flex-col gap-3 p-3 sm:p-4">
        <div className="space-y-2">
          <Skeleton className="h-4 w-1/3 lumex-shimmer" />
          <div className="min-h-11 space-y-2">
            <Skeleton className="h-4 w-full lumex-shimmer" />
            <Skeleton className="h-4 w-4/5 lumex-shimmer" />
          </div>
          <div className="min-h-10 pt-1">
            <Skeleton className="h-4 w-3/4 lumex-shimmer" />
          </div>
        </div>
        <div className="mt-auto space-y-3">
          <div className="min-h-14 space-y-2">
            <Skeleton className="h-6 w-4/5 lumex-shimmer" />
            <Skeleton className="h-3 w-1/2 lumex-shimmer" />
          </div>
          <Skeleton className="h-11 w-full rounded-control lumex-shimmer" />
        </div>
      </div>
    </div>
  );
};
