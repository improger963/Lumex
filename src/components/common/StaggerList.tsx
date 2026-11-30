import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import {
  staggerContainer,
  staggerItem,
  useLumexVariants,
} from '../../lib/motion';

type StaggerProps = {
  children: ReactNode;
  className?: string;
};

export function StaggerList({ children, className }: StaggerProps) {
  const variants = useLumexVariants(staggerContainer);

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

export function StaggerItem({ children, className }: StaggerProps) {
  const variants = useLumexVariants(staggerItem);

  return (
    <motion.div variants={variants} className={className}>
      {children}
    </motion.div>
  );
}
