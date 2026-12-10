import { useEffect, useRef, useState } from 'react';
import { useNavigation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PROGRESS_BAR_TIMING, useLumexReducedMotion } from '../../lib/motion';

type ProgressPhase = 'hidden' | 'loading' | 'completing';

export type RouteProgressBarProps = {
  /** Optional explicit pending override for deterministic tests; defaults to React Router useNavigation(). */
  pending?: boolean;
  /** Delay before showing the bar so instant navigations never flash (default 120ms). */
  showDelayMs?: number;
  /** Completion fade-out duration (default 220ms, <= 240ms). */
  completionFadeMs?: number;
  /** Stop decorative trickling after this interval; remain pending until the router settles. */
  safetyTimeoutMs?: number;
};

function useRouterPending(): boolean {
  const navigation = useNavigation();
  return navigation.state !== 'idle';
}

/**
 * Single global route-transition progress bar driven by React Router's
 * `useNavigation()` state (covering `route.lazy()` chunk loads, loaders, and actions).
 *
 * - Delay threshold: 120ms -> zero flash on fast/cached navigations.
 * - GPU-only (`transform: scaleX(...)` + `opacity`) -> CLS delta 0.
 * - Z-index from documented `--lumex-z-progress` token (above sticky headers & drawers).
 * - Reduced motion: no pulse/trickle animation, opacity-only fade <= 120ms.
 */
export function RouteProgressBar({
  pending,
  showDelayMs = PROGRESS_BAR_TIMING.showDelayMs,
  completionFadeMs = PROGRESS_BAR_TIMING.completionFadeMs,
  safetyTimeoutMs = PROGRESS_BAR_TIMING.safetyTimeoutMs,
}: RouteProgressBarProps) {
  const { t } = useTranslation();
  const prefersReduced = useLumexReducedMotion();
  const routerPending = useRouterPending();
  const isPending = pending ?? routerPending;

  const [phase, setPhase] = useState<ProgressPhase>('hidden');
  const [progress, setProgress] = useState(0);

  const phaseRef = useRef<ProgressPhase>('hidden');
  const pendingRef = useRef(isPending);
  pendingRef.current = isPending;

  const showTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const trickleTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const completeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const safetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fadeMs = prefersReduced
    ? Math.min(PROGRESS_BAR_TIMING.reducedFadeMs, 120)
    : Math.min(completionFadeMs, 240);

  const clearTimers = () => {
    if (showTimerRef.current !== null) {
      clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
    if (trickleTimerRef.current !== null) {
      clearInterval(trickleTimerRef.current);
      trickleTimerRef.current = null;
    }
    if (completeTimerRef.current !== null) {
      clearTimeout(completeTimerRef.current);
      completeTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  };

  useEffect(() => {
    const startTrickle = () => {
      if (trickleTimerRef.current !== null) {
        clearInterval(trickleTimerRef.current);
      }
      if (prefersReduced) return;
      trickleTimerRef.current = setInterval(() => {
        setProgress((prev) => {
          if (prev >= 0.92) return prev;
          return Math.min(0.92, prev + (0.92 - prev) * 0.14);
        });
      }, PROGRESS_BAR_TIMING.trickleIntervalMs);
    };

    const finishBar = () => {
      if (showTimerRef.current !== null) {
        clearTimeout(showTimerRef.current);
        showTimerRef.current = null;
      }
      if (trickleTimerRef.current !== null) {
        clearInterval(trickleTimerRef.current);
        trickleTimerRef.current = null;
      }
      if (safetyTimerRef.current !== null) {
        clearTimeout(safetyTimerRef.current);
        safetyTimerRef.current = null;
      }

      if (phaseRef.current === 'hidden') {
        return;
      }

      phaseRef.current = 'completing';
      setPhase('completing');
      setProgress(1);

      if (completeTimerRef.current !== null) {
        clearTimeout(completeTimerRef.current);
      }
      completeTimerRef.current = setTimeout(() => {
        completeTimerRef.current = null;
        phaseRef.current = 'hidden';
        setPhase('hidden');
        setProgress(0);
      }, fadeMs);
    };

    if (isPending) {
      if (completeTimerRef.current !== null) {
        clearTimeout(completeTimerRef.current);
        completeTimerRef.current = null;
      }

      if (phaseRef.current === 'hidden') {
        if (showTimerRef.current === null) {
          showTimerRef.current = setTimeout(() => {
            showTimerRef.current = null;
            if (!pendingRef.current) return;
            phaseRef.current = 'loading';
            setPhase('loading');
            setProgress(0.22);
            startTrickle();
          }, showDelayMs);
        }
      } else {
        phaseRef.current = 'loading';
        setPhase('loading');
        setProgress((prev) => (prev < 0.22 || prev >= 1 ? 0.28 : prev));
        startTrickle();
      }

      if (safetyTimerRef.current !== null) {
        clearTimeout(safetyTimerRef.current);
      }
      safetyTimerRef.current = setTimeout(() => {
        safetyTimerRef.current = null;
        if (trickleTimerRef.current !== null) {
          clearInterval(trickleTimerRef.current);
          trickleTimerRef.current = null;
        }
      }, safetyTimeoutMs);
    } else {
      finishBar();
    }
  }, [isPending, showDelayMs, fadeMs, safetyTimeoutMs, prefersReduced]);

  useEffect(() => clearTimers, []);

  if (phase === 'hidden') {
    return null;
  }

  const displayedScale =
    prefersReduced && phase === 'loading' ? 0.65 : progress;

  return (
    <div
      data-testid="route-progress-bar"
      data-state={phase}
      role="progressbar"
      aria-label={t('common.loadingPage')}
      style={{
        opacity: phase === 'completing' ? 0 : 1,
        transition: `opacity ${fadeMs}ms cubic-bezier(0.22, 1, 0.36, 1)`,
      }}
      className="no-print pointer-events-none fixed inset-x-0 top-0 z-(--lumex-z-progress) h-0.5 overflow-hidden bg-emerald-500/15"
    >
      <div
        className="h-full w-full origin-left bg-emerald-600"
        style={{
          transform: `scaleX(${displayedScale})`,
          transition: prefersReduced
            ? 'none'
            : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      />
    </div>
  );
}
