import { useEffect, useState } from 'react';

type ScrollThresholdOptions = {
  /** Offset (px) that switches the state on. */
  enter?: number;
  /**
   * Lower offset (px) that switches the state back off. The gap between the two
   * is the hysteresis band: iOS elastic scrolling and sub-pixel wobble can
   * re-cross a single threshold several times per frame, which would flicker
   * sticky chrome, so entering and leaving use different boundaries.
   */
  exit?: number;
};

/**
 * Boolean "page is scrolled" state for sticky chrome (header compact mode,
 * elevation, shadow).
 *
 * A single passive listener is coalesced into one rAF frame and React only
 * re-renders when the boolean actually flips — never once per pixel.
 */
export function useScrollThreshold({
  enter = 64,
  exit = 16,
}: ScrollThresholdOptions = {}): boolean {
  const [active, setActive] = useState(
    // Reading the offset during the initializer avoids a tall-chrome frame when
    // the page is reloaded or restored mid-document.
    () => typeof window !== 'undefined' && window.scrollY > enter,
  );
  // Never let the release offset reach the enter offset: that would remove the
  // hysteresis band and reintroduce the flicker this hook exists to prevent.
  const releaseAt = Math.min(exit, Math.max(0, enter - 1));

  useEffect(() => {
    let frame = 0;

    const measure = () => {
      frame = 0;
      const offset = window.scrollY;
      setActive((previous) => (previous ? offset > releaseAt : offset > enter));
    };

    const onScroll = () => {
      if (frame !== 0) return;
      frame = window.requestAnimationFrame(measure);
    };

    // Apply the state of a restored / deep-linked scroll position on mount.
    measure();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame !== 0) window.cancelAnimationFrame(frame);
    };
  }, [enter, releaseAt]);

  return active;
}
