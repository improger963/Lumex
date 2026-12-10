import { useEffect, useMemo, useState } from 'react';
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

/**
 * Motion duration contract (seconds). Published to `--motion-*` CSS custom
 * properties in `src/main.tsx` so CSS transitions and Framer Motion share one clock:
 * - Micro feedback: 100–150ms (`instant`, `feedback`, `micro`, `button`)
 * - Standard interaction: 180–240ms (`standard`, `hover`, `selection`)
 * - Component transition: 240–320ms (`page`, `dialog`, `component`, `drawer`, `image`)
 * - Major layout transition: 300–400ms (`layout`)
 */
export const MOTION_DURATION = {
  instant: 0.1,
  feedback: 0.14,
  micro: 0.14,
  button: 0.15,
  selection: 0.19,
  standard: 0.2,
  hover: 0.2,
  page: 0.24,
  dialog: 0.26,
  component: 0.28,
  drawer: 0.28,
  image: 0.32,
  layout: 0.34,
  hero: 0.65,
} as const;

export const REDUCED_DURATION = {
  none: 0,
  opacity: 0.1, // <= 120ms opacity-only ceiling for reduced motion
} as const;

export const PROGRESS_BAR_TIMING = {
  showDelayMs: 120,
  completionFadeMs: 220, // <= 240ms
  reducedFadeMs: 100, // <= 120ms opacity-only
  trickleIntervalMs: 180,
  safetyTimeoutMs: 15000,
} as const;

export const LUMEX_Z_INDEX = {
  sticky: 45,
  dropdown: 50,
  drawer: 55,
  progress: 70,
  skipLink: 100,
} as const;

export const LUMEX_EASE = [0.22, 1, 0.36, 1] as const;
export const LUMEX_EASE_EMPHASIS = [0.16, 1, 0.3, 1] as const;
export const LUMEX_EASE_EXIT = [0.4, 0, 1, 1] as const;

export const LUMEX_SPRING = {
  /** Tactile micro-springs for toggles, steppers, counters, selection rings */
  tactile: { type: 'spring', stiffness: 520, damping: 34, mass: 0.7 } as const,
  /** Crisp standard spring for nav indicators, tabs, and popovers */
  snappy: { type: 'spring', stiffness: 440, damping: 34, mass: 0.85 } as const,
  /** Restrained spring for drawers, layout reflows, and sticky toolbars */
  gentle: { type: 'spring', stiffness: 340, damping: 32, mass: 0.95 } as const,
} as const;

export function getReducedTransition(
  prefersReduced: boolean,
  transition: Transition,
): Transition {
  return prefersReduced ? { duration: REDUCED_DURATION.none } : transition;
}

export const LUMEX_INTERACTION = {
  cardHover: (prefersReduced: boolean) =>
    prefersReduced
      ? {}
      : {
          y: -2,
          transition: { duration: MOTION_DURATION.hover, ease: LUMEX_EASE },
        },
  buttonPress: (prefersReduced: boolean) =>
    prefersReduced
      ? {}
      : {
          scale: 0.97,
          transition: { duration: MOTION_DURATION.instant, ease: LUMEX_EASE },
        },
  subtlePress: (prefersReduced: boolean) =>
    prefersReduced
      ? {}
      : {
          scale: 0.985,
          transition: { duration: MOTION_DURATION.instant, ease: LUMEX_EASE },
        },
  iconBump: (prefersReduced: boolean) =>
    prefersReduced
      ? undefined
      : {
          scale: [1, 1.16, 1],
          transition: { duration: MOTION_DURATION.standard, ease: LUMEX_EASE },
        },
} as const;

export const staggerContainer: Variants = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.025,
      delayChildren: 0,
    },
  },
};

export const staggerItem: Variants = {
  hidden: { opacity: 0, y: 8 },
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
  exit: {
    opacity: 0,
    scale: 0.98,
    transition: { duration: MOTION_DURATION.micro, ease: LUMEX_EASE_EXIT },
  },
};

export const pageTransition: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { duration: MOTION_DURATION.page, ease: LUMEX_EASE },
  },
};

export const enterExitFade: Variants = {
  hidden: { opacity: 0, y: 4 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: MOTION_DURATION.standard, ease: LUMEX_EASE },
  },
  exit: {
    opacity: 0,
    y: -3,
    transition: { duration: MOTION_DURATION.micro, ease: LUMEX_EASE_EXIT },
  },
};

export const enterExitSlideUp: Variants = {
  hidden: { opacity: 0, y: 12 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: MOTION_DURATION.component, ease: LUMEX_EASE },
  },
  exit: {
    opacity: 0,
    y: 10,
    transition: { duration: MOTION_DURATION.micro, ease: LUMEX_EASE_EXIT },
  },
};

export const collapseVariants: Variants = {
  collapsed: {
    height: 0,
    opacity: 0,
    transition: { duration: MOTION_DURATION.standard, ease: LUMEX_EASE },
  },
  expanded: {
    height: 'auto',
    opacity: 1,
    transition: { duration: MOTION_DURATION.component, ease: LUMEX_EASE },
  },
};

export const statusFeedbackVariants: Variants = {
  idle: { opacity: 1, x: 0, scale: 1 },
  pending: {
    opacity: 0.92,
    x: 0,
    scale: 0.99,
    transition: { duration: MOTION_DURATION.micro, ease: LUMEX_EASE },
  },
  success: {
    opacity: 1,
    x: 0,
    scale: [0.96, 1.03, 1],
    transition: { duration: MOTION_DURATION.standard, ease: LUMEX_EASE },
  },
  error: {
    opacity: 1,
    x: [0, -4, 4, -2, 0],
    scale: 1,
    transition: { duration: MOTION_DURATION.component, ease: LUMEX_EASE },
  },
};

export const drawerSlideVariants = {
  right: {
    hidden: { opacity: 0, x: 24 },
    visible: {
      opacity: 1,
      x: 0,
      transition: { duration: MOTION_DURATION.drawer, ease: LUMEX_EASE },
    },
    exit: {
      opacity: 0,
      x: 18,
      transition: { duration: MOTION_DURATION.standard, ease: LUMEX_EASE_EXIT },
    },
  } satisfies Variants,
  left: {
    hidden: { opacity: 0, x: -24 },
    visible: {
      opacity: 1,
      x: 0,
      transition: { duration: MOTION_DURATION.drawer, ease: LUMEX_EASE },
    },
    exit: {
      opacity: 0,
      x: -18,
      transition: { duration: MOTION_DURATION.standard, ease: LUMEX_EASE_EXIT },
    },
  } satisfies Variants,
  bottom: {
    hidden: { opacity: 0, y: 20 },
    visible: {
      opacity: 1,
      y: 0,
      transition: { duration: MOTION_DURATION.drawer, ease: LUMEX_EASE },
    },
    exit: {
      opacity: 0,
      y: 16,
      transition: { duration: MOTION_DURATION.standard, ease: LUMEX_EASE_EXIT },
    },
  } satisfies Variants,
};

export const listReorderTransition: Transition = {
  layout: { duration: MOTION_DURATION.component, ease: LUMEX_EASE },
};

export function createReducedVariants(variants: Variants): Variants {
  const result: Variants = {};
  for (const key of Object.keys(variants)) {
    const state = variants[key];
    if (typeof state === 'object' && state !== null) {
      const next: Record<string, unknown> = { ...state };
      if ('opacity' in next && key !== 'collapsed' && key !== 'exit') {
        next.opacity = 1;
      }
      if ('x' in next) next.x = 0;
      if ('y' in next) next.y = 0;
      if ('scale' in next) next.scale = 1;
      if ('transition' in next && typeof next.transition === 'object' && next.transition !== null) {
        next.transition = { duration: 0, staggerChildren: 0, delayChildren: 0 };
      } else {
        next.transition = { duration: 0 };
      }
      result[key] = next as Variants[string];
    } else {
      result[key] = state;
    }
  }
  return result;
}

export function useLumexVariants(variants: Variants): Variants {
  const prefersReduced = useLumexReducedMotion();
  return useMemo(
    () => (prefersReduced ? createReducedVariants(variants) : variants),
    [prefersReduced, variants],
  );
}
