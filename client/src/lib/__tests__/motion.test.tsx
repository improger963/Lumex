import { act, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CollapseRegion,
  InlineProgressTrack,
  StateFeedbackSwap,
  ViewportReveal,
} from '../../components/common/MotionPrimitives';
import { StaggerItem, StaggerList } from '../../components/common/StaggerList';
import {
  LUMEX_INTERACTION,
  LUMEX_SPRING,
  LUMEX_Z_INDEX,
  MOTION_DURATION,
  PROGRESS_BAR_TIMING,
  REDUCED_DURATION,
  collapseVariants,
  createReducedVariants,
  enterExitFade,
  getReducedTransition,
  staggerContainer,
  staggerItem,
  statusFeedbackVariants,
  useLumexReducedMotion,
} from '../motion';

function ReducedMotionProbe() {
  const reduced = useLumexReducedMotion();
  return <span data-testid="reduced-probe">{reduced ? 'reduced' : 'full'}</span>;
}

describe('LUMEX motion foundation', () => {
  const originalMatchMedia = window.matchMedia;
  let reducedMatches = false;
  let listeners: Array<(event: MediaQueryListEvent) => void> = [];

  beforeEach(() => {
    reducedMatches = false;
    listeners = [];
    window.matchMedia = ((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)' ? reducedMatches : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: (_event: string, cb: EventListenerOrEventListenerObject) => {
        if (typeof cb === 'function') {
          listeners.push(cb as (event: MediaQueryListEvent) => void);
        }
      },
      removeEventListener: (_event: string, cb: EventListenerOrEventListenerObject) => {
        listeners = listeners.filter((item) => item !== cb);
      },
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it('defines consistent duration tiers and controlled springs', () => {
    expect(MOTION_DURATION.instant).toBeGreaterThanOrEqual(0.1);
    expect(MOTION_DURATION.micro).toBeLessThanOrEqual(0.15);
    expect(MOTION_DURATION.standard).toBeGreaterThanOrEqual(0.18);
    expect(MOTION_DURATION.standard).toBeLessThanOrEqual(0.24);
    expect(MOTION_DURATION.component).toBeGreaterThanOrEqual(0.24);
    expect(MOTION_DURATION.component).toBeLessThanOrEqual(0.32);
    expect(MOTION_DURATION.layout).toBeGreaterThanOrEqual(0.3);
    expect(MOTION_DURATION.layout).toBeLessThanOrEqual(0.4);

    expect(LUMEX_SPRING.snappy.type).toBe('spring');
    expect(LUMEX_SPRING.tactile.type).toBe('spring');
    expect(LUMEX_SPRING.gentle.type).toBe('spring');

    expect(PROGRESS_BAR_TIMING.showDelayMs).toBe(120);
    expect(PROGRESS_BAR_TIMING.completionFadeMs).toBeLessThanOrEqual(240);
    expect(PROGRESS_BAR_TIMING.reducedFadeMs).toBeLessThanOrEqual(120);
    expect(REDUCED_DURATION.opacity).toBeLessThanOrEqual(0.12);

    expect(LUMEX_Z_INDEX.progress).toBeGreaterThan(LUMEX_Z_INDEX.drawer);
    expect(LUMEX_Z_INDEX.drawer).toBeGreaterThan(LUMEX_Z_INDEX.dropdown);
    expect(LUMEX_Z_INDEX.dropdown).toBeGreaterThan(LUMEX_Z_INDEX.sticky);
    expect(LUMEX_Z_INDEX.skipLink).toBeGreaterThan(LUMEX_Z_INDEX.progress);
  });

  it('neutralizes transforms, delays and durations for reduced motion variants', () => {
    const reducedItem = createReducedVariants(staggerItem);
    const hidden = reducedItem.hidden as Record<string, unknown>;
    const visible = reducedItem.visible as Record<string, unknown>;
    expect(hidden.opacity).toBe(1);
    expect(hidden.y).toBe(0);
    expect(visible.transition).toEqual({ duration: 0, staggerChildren: 0, delayChildren: 0 });

    const reducedContainer = createReducedVariants(staggerContainer);
    expect((reducedContainer.visible as Record<string, unknown>).transition).toEqual({
      duration: 0,
      staggerChildren: 0,
      delayChildren: 0,
    });

    const reducedCollapse = createReducedVariants(collapseVariants);
    expect((reducedCollapse.collapsed as Record<string, unknown>).opacity).toBe(0);
    expect((reducedCollapse.expanded as Record<string, unknown>).opacity).toBe(1);

    const reducedFade = createReducedVariants(enterExitFade);
    expect((reducedFade.hidden as Record<string, unknown>).y).toBe(0);

    const reducedFeedback = createReducedVariants(statusFeedbackVariants);
    expect((reducedFeedback.error as Record<string, unknown>).x).toBe(0);

    expect(getReducedTransition(true, { duration: 0.3 })).toEqual({ duration: 0 });
    expect(LUMEX_INTERACTION.cardHover(true)).toEqual({});
    expect(LUMEX_INTERACTION.buttonPress(true)).toEqual({});
  });

  it('reacts to OS prefers-reduced-motion media query updates and cleans up listeners', () => {
    const { unmount } = render(<ReducedMotionProbe />);
    expect(screen.getByTestId('reduced-probe').textContent).toBe('full');
    expect(listeners).toHaveLength(1);

    act(() => {
      reducedMatches = true;
      for (const listener of listeners) {
        listener({ matches: true } as MediaQueryListEvent);
      }
    });
    expect(screen.getByTestId('reduced-probe').textContent).toBe('reduced');

    unmount();
    expect(listeners).toHaveLength(0);
  });

  it('renders CollapseRegion, StateFeedbackSwap, InlineProgressTrack, and immediate StaggerItem safely', () => {
    const { rerender, unmount } = render(
      <div>
        <CollapseRegion open={false} id="region-1">
          <span>Hidden Detail</span>
        </CollapseRegion>
        <StateFeedbackSwap state="idle">Add to cart</StateFeedbackSwap>
        <InlineProgressTrack active label="Background refresh" />
        <StaggerList immediate>
          <StaggerItem immediate>
            <span>Priority card</span>
          </StaggerItem>
        </StaggerList>
        <ViewportReveal>
          <span>Section content</span>
        </ViewportReveal>
      </div>,
    );

    expect(screen.queryByText('Hidden Detail')).toBeNull();
    expect(screen.getByRole('progressbar', { name: 'Background refresh' })).toBeTruthy();
    expect(screen.getByText('Priority card')).toBeTruthy();
    expect(screen.getByText('Section content')).toBeTruthy();

    rerender(
      <div>
        <CollapseRegion open id="region-1">
          <span>Hidden Detail</span>
        </CollapseRegion>
        <StateFeedbackSwap state="success">Added</StateFeedbackSwap>
        <InlineProgressTrack active={false} label="Background refresh" />
      </div>,
    );

    expect(screen.getByText('Hidden Detail')).toBeTruthy();
    expect(screen.getByText('Added')).toBeTruthy();
    unmount();

    const reserved = render(<InlineProgressTrack active={false} reserveSpace />);
    expect(reserved.container.firstElementChild?.className).toContain('h-0.5');
    expect(within(reserved.container as HTMLElement).queryByRole('progressbar')).toBeNull();
    reserved.unmount();
  });
});
