import React from 'react';
import { cn } from '../../lib/utils';
import { useLumexReducedMotion } from '../../lib/motion';
import { BrandStar } from '../brand/BrandMark';

export type SparkSpinnerProps = {
  size?: number;
  className?: string;
};

export const SparkSpinner: React.FC<SparkSpinnerProps> = ({
  size = 16,
  className,
}) => {
  const prefersReduced = useLumexReducedMotion();

  return (
    <BrandStar
      size={size}
      className={cn(
        'text-emerald-700',
        !prefersReduced && 'animate-spin',
        className,
      )}
      {...(!prefersReduced ? { style: { animationDuration: '1.2s' } } : {})}
    />
  );
};
