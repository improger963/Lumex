import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { pageTransition, useLumexVariants } from '../../lib/motion';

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
      className={className}
    >
      {children}
    </motion.div>
  );
}
