import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useScrollThreshold } from '../useScrollThreshold';

/** jsdom exposes scrollY as a getter, so it has to be redefined per test. */
function setScrollY(value: number) {
  Object.defineProperty(window, 'scrollY', {
    value,
    configurable: true,
    writable: true,
  });
}

/** Fires a scroll event and lets the coalescing rAF frame run. */
async function scrollTo(value: number) {
  setScrollY(value);
  await act(async () => {
    window.dispatchEvent(new Event('scroll'));
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  });
}

describe('useScrollThreshold', () => {
  afterEach(() => {
    setScrollY(0);
  });

  it('activates only after the enter threshold is crossed', async () => {
    setScrollY(0);
    const { result } = renderHook(() => useScrollThreshold({ enter: 72, exit: 24 }));

    expect(result.current).toBe(false);

    await scrollTo(60);
    expect(result.current).toBe(false);

    await scrollTo(80);
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('keeps the state through the hysteresis band and releases below exit', async () => {
    setScrollY(0);
    const { result } = renderHook(() => useScrollThreshold({ enter: 72, exit: 24 }));

    await scrollTo(120);
    await waitFor(() => expect(result.current).toBe(true));

    // Inside the 24–72px band nothing changes: that is what stops the elastic
    // scroll wobble from flickering the chrome.
    await scrollTo(40);
    expect(result.current).toBe(true);

    await scrollTo(12);
    await waitFor(() => expect(result.current).toBe(false));

    // And the band works in both directions.
    await scrollTo(60);
    expect(result.current).toBe(false);
  });

  it('applies the restored scroll position on mount and cleans up its listener', async () => {
    setScrollY(400);
    const removed: string[] = [];
    const originalRemove = window.removeEventListener.bind(window);
    window.removeEventListener = ((type: string, ...rest: unknown[]) => {
      removed.push(type);
      return originalRemove(type, ...(rest as [EventListenerOrEventListenerObject]));
    }) as typeof window.removeEventListener;

    const { result, unmount } = renderHook(() => useScrollThreshold({ enter: 72, exit: 24 }));
    expect(result.current).toBe(true);

    unmount();
    expect(removed).toContain('scroll');
    window.removeEventListener = originalRemove;
  });
});
