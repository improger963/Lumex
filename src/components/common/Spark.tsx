import React from 'react';
import { cn } from '../../lib/utils';
import { useLumexReducedMotion } from '../../lib/motion';
import { BrandStar } from '../brand/BrandMark';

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
    <BrandStar
      size={size}
      className={cn(
        'text-emerald-500',
        shouldAnimate && 'animate-spin',
        className,
      )}
      {...(shouldAnimate ? { style: { animationDuration: '8s' } } : {})}
    />
  );
};
