import React from 'react';
import { cn } from '../../lib/utils';
import { Skeleton } from '../ui/skeleton';

export type SkeletonCardProps = {
  className?: string;
  style?: React.CSSProperties;
  variant?: 'grid' | 'list';
};

export const SkeletonCard: React.FC<SkeletonCardProps> = ({
  className,
  style,
  variant = 'grid',
}) => {
  if (variant === 'list') {
    return (
      <div
        style={style}
        aria-hidden="true"
        className={cn('grid grid-cols-[6rem_minmax(0,1fr)] items-start gap-3 rounded-card border border-border-subtle bg-surface p-3 shadow-1 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4 sm:p-4 xl:grid-cols-[9rem_minmax(0,1fr)_11rem] xl:items-center', className)}
      >
        <Skeleton className="aspect-square w-full rounded-control lumex-shimmer" />
        <div className="min-w-0 space-y-3 py-1">
          <Skeleton className="h-4 w-1/3 lumex-shimmer" />
          <Skeleton className="h-5 w-full lumex-shimmer" />
          <Skeleton className="h-5 w-4/5 lumex-shimmer" />
          <Skeleton className="h-4 w-2/3 lumex-shimmer" />
        </div>
        <div className="col-span-2 flex flex-wrap items-end justify-between gap-3 xl:col-span-1 xl:flex-col">
          <Skeleton className="h-12 w-28 lumex-shimmer" />
          <Skeleton className="h-11 w-44 max-w-full rounded-control lumex-shimmer" />
        </div>
      </div>
    );
  }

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
      <div className="flex flex-1 flex-col gap-3 p-3 sm:p-5">
        <div className="space-y-2">
          <Skeleton className="h-4 w-1/3 lumex-shimmer" />
          <div className="min-h-[2.9em] space-y-2">
            <Skeleton className="h-4 w-full lumex-shimmer" />
            <Skeleton className="h-4 w-4/5 lumex-shimmer" />
          </div>
          <div className="min-h-9 pt-0.5">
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
