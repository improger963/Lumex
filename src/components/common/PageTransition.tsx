import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import {
  LUMEX_EASE,
  MOTION_DURATION,
  pageTransition,
  useLumexReducedMotion,
  useLumexVariants,
} from '../../lib/motion';
import { cn } from '../../lib/utils';

type PageTransitionProps = {
  children: ReactNode;
  className?: string;
  mode?: 'fade' | 'subtle';
};

export function PageTransition({
  children,
  className,
  mode = 'fade',
}: PageTransitionProps) {
  const prefersReduced = useLumexReducedMotion();
  const variants = useLumexVariants(pageTransition);

  if (mode === 'subtle') {
    return (
      <motion.div
        initial={prefersReduced ? false : { opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{
          duration: prefersReduced ? 0 : MOTION_DURATION.standard,
          ease: LUMEX_EASE,
        }}
        className={cn('min-w-0 w-full', className)}
      >
        {children}
      </motion.div>
    );
  }

  return (
    <motion.div
      variants={variants}
      initial={prefersReduced ? false : 'hidden'}
      animate="visible"
      className={cn('min-w-0 w-full', className)}
    >
      {children}
    </motion.div>
  );
}
