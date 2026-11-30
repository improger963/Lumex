import React from 'react';
import { cn } from '../../lib/utils';

export type GrainOverlayProps = {
  className?: string;
  opacity?: number;
};

export const GrainOverlay: React.FC<GrainOverlayProps> = ({
  className,
  opacity = 0.03,
}) => {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute inset-0 z-10 lumex-grain',
        className,
      )}
      style={{ opacity }}
    />
  );
};
