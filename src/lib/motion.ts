import { useEffect, useState } from 'react';
import type { Transition, Variants } from 'motion/react';

export function useLumexReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}

export const MOTION_DURATION = {
  instant: 0.12,
  micro: 0.16,
  button: 0.16,
  hover: 0.24,
  image: 0.36,
  dialog: 0.26,
  drawer: 0.3,
  hero: 0.7,
  standard: 0.26,
  page: 0.26,
} as const;

export const LUMEX_EASE = [0.22, 1, 0.36, 1] as const;

export function getTransition(
  duration: number,
  prefersReduced = false,
): Transition {
  if (prefersReduced) {
    return { duration: 0 };
  }
  return {
    duration,
    ease: LUMEX_EASE,
  };
}

export const fadeIn: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { duration: MOTION_DURATION.standard, ease: LUMEX_EASE },
  },
};

export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: MOTION_DURATION.standard, ease: LUMEX_EASE },
  },
};

export const fadeUpSmall: Variants = {
  hidden: { opacity: 0, y: 8 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: MOTION_DURATION.hover, ease: LUMEX_EASE },
  },
};

export const staggerContainer: Variants = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.02,
      delayChildren: 0,
    },
  },
};

export const staggerItem: Variants = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: MOTION_DURATION.page, ease: LUMEX_EASE },
  },
};

export const scaleIn: Variants = {
  hidden: { opacity: 0, scale: 0.98 },
  visible: {
    opacity: 1,
    scale: 1,
    transition: { duration: MOTION_DURATION.dialog, ease: LUMEX_EASE },
  },
};

export const imageReveal: Variants = {
  hidden: { opacity: 0, scale: 1.02 },
  visible: {
    opacity: 1,
    scale: 1,
    transition: { duration: MOTION_DURATION.image, ease: LUMEX_EASE },
  },
};

export const slideInRight: Variants = {
  hidden: { opacity: 0, x: 24 },
  visible: {
    opacity: 1,
    x: 0,
    transition: { duration: MOTION_DURATION.standard, ease: LUMEX_EASE },
  },
};

export const slideInBottom: Variants = {
  hidden: { opacity: 0, y: 24 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: MOTION_DURATION.standard, ease: LUMEX_EASE },
  },
};

export const pageTransition: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { duration: MOTION_DURATION.page, ease: LUMEX_EASE },
  },
};

export const hoverLift = {
  y: -2,
  transition: { duration: MOTION_DURATION.hover, ease: LUMEX_EASE },
};

export const pressEffect = {
  scale: 0.98,
  transition: { duration: MOTION_DURATION.instant },
};

export const accordionVariant: Variants = {
  hidden: { height: 0, opacity: 0 },
  visible: {
    height: 'auto',
    opacity: 1,
    transition: { duration: MOTION_DURATION.hover, ease: LUMEX_EASE },
  },
};

export function createReducedVariants(variants: Variants): Variants {
  const result: Variants = {};
  for (const key of Object.keys(variants)) {
    const state = variants[key];
    if (typeof state === 'object' && state !== null) {
      result[key] = {
        ...state,
        ...('opacity' in state ? { opacity: 1 } : {}),
        x: 0,
        y: 0,
        scale: 1,
        transition: { duration: 0 },
      };
    } else {
      result[key] = state;
    }
  }
  return result;
}

export function useLumexVariants(variants: Variants): Variants {
  const prefersReduced = useLumexReducedMotion();
  return prefersReduced ? createReducedVariants(variants) : variants;
}
