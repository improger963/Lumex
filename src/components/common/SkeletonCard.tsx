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
      className={cn(
        'rounded-lg border border-lumex-mist bg-white p-4 space-y-4 shadow-card',
        className,
      )}
    >
      <Skeleton className="aspect-[4/5] w-full rounded-md lumex-shimmer" />
      <div className="space-y-2">
        <Skeleton className="h-4 w-3/4 lumex-shimmer" />
        <Skeleton className="h-4 w-1/2 lumex-shimmer" />
      </div>
      <div className="flex items-center justify-between pt-2">
        <Skeleton className="h-6 w-24 lumex-shimmer" />
        <Skeleton className="h-9 w-28 rounded-md lumex-shimmer" />
      </div>
    </div>
  );
};
