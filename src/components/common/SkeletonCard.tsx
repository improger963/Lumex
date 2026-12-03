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
        'space-y-4 rounded-card border border-border-subtle bg-surface p-3.5 shadow-1',
        className,
      )}
    >
      <Skeleton className="aspect-[4/5] w-full rounded-control lumex-shimmer" />
      <div className="space-y-2">
        <Skeleton className="h-3 w-1/3 lumex-shimmer" />
        <Skeleton className="h-4 w-5/6 lumex-shimmer" />
      </div>
      <div className="flex items-center justify-between pt-1">
        <Skeleton className="h-5 w-24 lumex-shimmer" />
      </div>
    </div>
  );
};
