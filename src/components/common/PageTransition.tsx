import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { pageTransition, useLumexVariants } from '../../lib/motion';
import { cn } from '../../lib/utils';

type PageTransitionProps = {
  children: ReactNode;
  className?: string;
};

export function PageTransition({ children, className }: PageTransitionProps) {
  const variants = useLumexVariants(pageTransition);

  return (
    <motion.div
      variants={variants}
      initial="hidden"
      animate="visible"
      className={cn('min-w-0 w-full', className)}
    >
      {children}
    </motion.div>
  );
}
