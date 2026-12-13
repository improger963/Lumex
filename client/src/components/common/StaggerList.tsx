import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import {
  staggerContainer,
  staggerItem,
  useLumexReducedMotion,
  useLumexVariants,
} from '../../lib/motion';

type StaggerProps = {
  children: ReactNode;
  className?: string;
  immediate?: boolean;
};

export function StaggerList({ children, className, immediate = false }: StaggerProps) {
  const prefersReduced = useLumexReducedMotion();
  const variants = useLumexVariants(staggerContainer);

  return (
    <motion.div
      variants={variants}
      initial={prefersReduced || immediate ? false : 'hidden'}
      animate="visible"
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({ children, className, immediate = false }: StaggerProps) {
  const prefersReduced = useLumexReducedMotion();
  const variants = useLumexVariants(staggerItem);

  if (immediate || prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div variants={variants} className={className}>
      {children}
    </motion.div>
  );
}
