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
 * - Fixed track, compositor-only indeterminate motion and opacity fade.
 * - Completion is a single left-to-right fill (never a fake percentage) so the
 *   bar reads as "done" before the page settles under it.
 * - Z-index from documented `--lumex-z-progress` token (above sticky headers & drawers).
 * - Reduced motion: stationary indicator, opacity-only fade <= 120ms.
 */
export function RouteProgressBar({
  pending,
  showDelayMs = PROGRESS_BAR_TIMING.showDelayMs,
  completionFadeMs = PROGRESS_BAR_TIMING.completionFadeMs,
}: RouteProgressBarProps) {
  const { t } = useTranslation();
  const prefersReduced = useLumexReducedMotion();
  const routerPending = useRouterPending();
  const isPending = pending ?? routerPending;

  const [phase, setPhase] = useState<ProgressPhase>('hidden');
  const phaseRef = useRef<ProgressPhase>('hidden');
  const fadeMs = prefersReduced
    ? PROGRESS_BAR_TIMING.reducedFadeMs
    : Math.min(completionFadeMs, 240);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const updatePhase = (next: ProgressPhase) => {
      phaseRef.current = next;
      setPhase(next);
    };

    if (isPending) {
      if (phaseRef.current === 'hidden') {
        timer = setTimeout(() => updatePhase('loading'), showDelayMs);
      } else {
        updatePhase('loading');
      }
    } else if (phaseRef.current !== 'hidden') {
      updatePhase('completing');
      timer = setTimeout(() => updatePhase('hidden'), fadeMs);
    }

    return () => clearTimeout(timer);
  }, [isPending, showDelayMs, fadeMs]);

  if (phase === 'hidden') return null;

  return (
    <div
      data-testid="route-progress-bar"
      data-state={phase}
      role="progressbar"
      aria-hidden={phase === 'completing' || undefined}
      aria-label={t('common.loadingPage')}
      style={{
        opacity: phase === 'completing' ? 0 : 1,
        transition: `opacity ${fadeMs}ms cubic-bezier(0.22, 1, 0.36, 1)`,
      }}
      className="no-print pointer-events-none fixed inset-x-0 top-0 z-(--lumex-z-progress) h-[3px] overflow-hidden bg-brand-500/15 sm:h-0.5"
    >
      <div
        className="lumex-route-progress-segment h-full w-1/3 bg-brand-600"
      />
    </div>
  );
}
