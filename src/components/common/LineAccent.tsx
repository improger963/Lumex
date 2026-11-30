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
        className={cn('h-[2px] w-6 bg-lumex-amber rounded-pill', className)}
        aria-hidden="true"
      />
    );
  }

  return (
    <motion.div
      initial={{ width: 0 }}
      animate={{ width: 24 }}
      transition={{ duration: 0.3, ease: LUMEX_EASE }}
      className={cn('h-[2px] bg-lumex-amber rounded-pill overflow-hidden', className)}
      aria-hidden="true"
    />
  );
};
