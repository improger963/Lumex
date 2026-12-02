import React from 'react';
import { motion } from 'motion/react';
import { cn } from '../../lib/utils';
import { useLumexReducedMotion, LUMEX_EASE } from '../../lib/motion';

export type LineAccentProps = {
  className?: string;
  animate?: boolean;
};

export const LineAccent: React.FC<LineAccentProps> = ({
  className,
  animate = true,
}) => {
  const prefersReduced = useLumexReducedMotion();
  const shouldAnimate = animate && !prefersReduced;

  if (!shouldAnimate) {
    return (
      <div
        className={cn('h-[2px] w-7 rounded-xs bg-accent-brass', className)}
        aria-hidden="true"
      />
    );
  }

  return (
    <motion.div
      initial={{ width: 0 }}
      animate={{ width: 28 }}
      transition={{ duration: 0.35, ease: LUMEX_EASE }}
      className={cn('h-[2px] overflow-hidden rounded-xs bg-accent-brass', className)}
      aria-hidden="true"
    />
  );
};
