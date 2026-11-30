import React from 'react';
import { cn } from '../../lib/utils';
import { useLumexReducedMotion } from '../../lib/motion';

export type SparkProps = {
  size?: number;
  className?: string;
  animated?: boolean;
};

export const Spark: React.FC<SparkProps> = ({
  size = 16,
  className,
  animated = false,
}) => {
  const prefersReduced = useLumexReducedMotion();
  const shouldAnimate = animated && !prefersReduced;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      className={cn(
        'inline-block text-lumex-amber shrink-0',
        shouldAnimate && 'animate-spin',
        className,
      )}
      style={shouldAnimate ? { animationDuration: '8s' } : undefined}
      aria-hidden="true"
    >
      <path d="M12 0C12 6.627 17.373 12 24 12C17.373 12 12 17.373 12 24C12 17.373 6.627 12 0 12C6.627 12 12 6.627 12 0Z" />
    </svg>
  );
};
