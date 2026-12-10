import type { ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  LUMEX_EASE,
  LUMEX_SPRING,
  MOTION_DURATION,
  collapseVariants,
  enterExitFade,
  getReducedTransition,
  statusFeedbackVariants,
  useLumexReducedMotion,
  useLumexVariants,
} from '../../lib/motion';
import { cn } from '../../lib/utils';

type CollapseRegionProps = {
  open: boolean;
  children: ReactNode;
  id?: string;
  className?: string;
  initial?: boolean;
  /** Disable unmounting when collapsed so form state inside remains mounted. */
  keepMounted?: boolean;
};

/**
 * Smooth height + opacity expand/collapse container honoring `prefers-reduced-motion`.
 * Keeps `overflow-hidden` strictly constrained to collapsible transition states.
 */
export function CollapseRegion({
  open,
  children,
  id,
  className,
  initial = false,
  keepMounted = false,
}: CollapseRegionProps) {
  const prefersReduced = useLumexReducedMotion();
  const variants = useLumexVariants(collapseVariants);

  if (keepMounted) {
    return (
      <motion.div
        id={id}
        initial={false}
        animate={open ? 'expanded' : 'collapsed'}
        variants={variants}
        aria-hidden={!open}
        inert={!open || undefined}
        className={cn(
          'overflow-hidden',
          !open && 'pointer-events-none select-none',
          className,
        )}
      >
        {children}
      </motion.div>
    );
  }

  return (
    <AnimatePresence initial={initial}>
      {open && (
        <motion.div
          id={id}
          key="collapse-content"
          initial="collapsed"
          animate="expanded"
          exit="collapsed"
          variants={variants}
          className={cn('overflow-hidden', className)}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export type FeedbackState = 'idle' | 'pending' | 'success' | 'error';

type StateFeedbackSwapProps = {
  state: FeedbackState;
  stateKey?: string;
  children: ReactNode;
  className?: string;
};

/**
 * Micro-transition wrapper for button and action state changes
 * (default -> pending -> success -> error) using transform + opacity only.
 */
export function StateFeedbackSwap({
  state,
  stateKey,
  children,
  className,
}: StateFeedbackSwapProps) {
  const prefersReduced = useLumexReducedMotion();
  const variants = useLumexVariants(statusFeedbackVariants);

  return (
    <motion.span
      key={stateKey ?? state}
      variants={variants}
      initial={prefersReduced ? false : { opacity: 0.7, scale: 0.96 }}
      animate={state}
      className={cn('inline-flex items-center justify-center gap-2', className)}
    >
      {children}
    </motion.span>
  );
}

type ViewportRevealProps = {
  children: ReactNode;
  className?: string;
  immediate?: boolean;
};

/**
 * Restrained section reveal that keeps content visible (opacity 0.96 -> 1)
 * while applying a subtle 8px vertical settle so nothing is ever trapped invisible.
 */
export function ViewportReveal({
  children,
  className,
  immediate = false,
}: ViewportRevealProps) {
  const prefersReduced = useLumexReducedMotion();
  const hasObserver = typeof IntersectionObserver !== 'undefined';

  if (prefersReduced || immediate || !hasObserver) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0.96, y: 8 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 'some' }}
      transition={{ duration: MOTION_DURATION.standard, ease: LUMEX_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

type SelectionIndicatorProps = {
  layoutId: string;
  className?: string;
};

/**
 * Shared-element active tab/nav indicator synced across route and tab changes.
 */
export function SelectionIndicator({
  layoutId,
  className,
}: SelectionIndicatorProps) {
  const prefersReduced = useLumexReducedMotion();

  return (
    <motion.span
      layoutId={layoutId}
      transition={getReducedTransition(prefersReduced, LUMEX_SPRING.snappy)}
      aria-hidden="true"
      className={className}
    />
  );
}

type PresenceFadeProps = {
  show: boolean;
  children: ReactNode;
  className?: string;
  itemKey?: string;
};

export function PresenceFade({
  show,
  children,
  className,
  itemKey = 'presence',
}: PresenceFadeProps) {
  const variants = useLumexVariants(enterExitFade);

  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div
          key={itemKey}
          variants={variants}
          initial="hidden"
          animate="visible"
          exit="exit"
          className={className}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

type InlineProgressTrackProps = {
  active: boolean;
  label?: string;
  className?: string;
  /** Reserve the 2px track height even when inactive to prevent micro layout shifts. */
  reserveSpace?: boolean;
};

/**
 * Restrained GPU-composited progress indicator for background refetches/sync
 * without replacing interactive content or causing layout shifts.
 */
export function InlineProgressTrack({
  active,
  label,
  className,
  reserveSpace = false,
}: InlineProgressTrackProps) {
  const prefersReduced = useLumexReducedMotion();

  const bar = (
    <AnimatePresence initial={false}>
      {active && (
        <motion.div
          key="progress-track"
          role="progressbar"
          aria-label={label}
          initial={prefersReduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{
            duration: prefersReduced ? 0 : MOTION_DURATION.micro,
            ease: LUMEX_EASE,
          }}
          className={cn(
            'pointer-events-none h-0.5 w-full overflow-hidden rounded-full bg-emerald-500/15',
            !reserveSpace && className,
          )}
        >
          <motion.div
            initial={prefersReduced ? false : { scaleX: 0.25, originX: 0 }}
            animate={
              prefersReduced
                ? { scaleX: 1 }
                : {
                    scaleX: [0.25, 0.72, 0.92],
                  }
            }
            transition={{
              duration: prefersReduced ? 0 : 1.1,
              ease: LUMEX_EASE,
            }}
            className="h-full w-full origin-left bg-emerald-600"
          />
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (!reserveSpace) {
    return bar;
  }

  return (
    <div className={cn('h-0.5 w-full overflow-hidden', className)}>
      {bar}
    </div>
  );
}
