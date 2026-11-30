import React from 'react';
import { motion } from 'motion/react';
import { useLumexReducedMotion, LUMEX_EASE } from '../../lib/motion';

export type RevealProps = {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  duration?: number;
  yOffset?: number;
};

export const Reveal: React.FC<RevealProps> = ({
  children,
  className,
  delay = 0,
  duration = 0.4,
  yOffset = 16,
}) => {
  const prefersReduced = useLumexReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: yOffset }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-15% 0px' }}
      transition={{ duration, delay, ease: LUMEX_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
};
