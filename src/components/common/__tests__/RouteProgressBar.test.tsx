import { I18nextProvider } from 'react-i18next';
import {
  createMemoryRouter,
  Link,
  Outlet,
  RouterProvider,
} from 'react-router-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../lib/i18n';
import { LUMEX_Z_INDEX, PROGRESS_BAR_TIMING } from '../../../lib/motion';
import { RouteProgressBar } from '../RouteProgressBar';

function installMatchMedia(reduced: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)' ? reduced : false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function ShellLayout() {
  return (
    <div>
      <RouteProgressBar />
      <nav>
        <Link to="/slow">Slow Page</Link>
        <Link to="/fast">Fast Page</Link>
        <Link to="/second">Second Page</Link>
        <Link to="/broken">Broken Page</Link>
      </nav>
      <main>
        <Outlet />
      </main>
    </div>
  );
}

describe('RouteProgressBar (data router lazy + useNavigation)', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    vi.useFakeTimers();
    installMatchMedia(false);
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows bar after 120ms on slow lazy chunk and completes within 240ms', async () => {
    const slowChunk = createDeferred<{ Component: () => React.ReactElement }>();

    const router = createMemoryRouter(
      [
        {
          element: <ShellLayout />,
          children: [
            { path: '/', element: <div>Home View</div> },
            {
              path: '/slow',
              lazy: async () => slowChunk.promise,
            },
          ],
        },
      ],
      { initialEntries: ['/'] },
    );

    const { unmount } = render(
      <I18nextProvider i18n={i18n}>
        <RouterProvider router={router} />
      </I18nextProvider>,
    );

    expect(screen.getByText('Home View')).toBeTruthy();
    expect(screen.queryByTestId('route-progress-bar')).toBeNull();

    fireEvent.click(screen.getByRole('link', { name: 'Slow Page' }));

    // Before 120ms threshold: bar must NOT appear yet
    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    expect(screen.queryByTestId('route-progress-bar')).toBeNull();

    // Past 120ms threshold: single bar appears with documented z-index token and zero-CLS fixed positioning
    await act(async () => {
      vi.advanceTimersByTime(25);
    });
    const bar = screen.getByTestId('route-progress-bar');
    expect(bar.getAttribute('data-state')).toBe('loading');
    expect(bar.getAttribute('role')).toBe('progressbar');
    expect(bar.hasAttribute('aria-valuenow')).toBe(false);

    await act(async () => {
      vi.advanceTimersByTime(16_000);
    });
    expect(screen.getByRole('progressbar').getAttribute('data-state')).toBe('loading');
    expect(bar.className).toContain('fixed');
    expect(bar.className).toContain('z-(--lumex-z-progress)');
    expect(LUMEX_Z_INDEX.progress).toBeGreaterThan(LUMEX_Z_INDEX.sticky);

    // Resolve chunk -> completing state -> fades out within <= 240ms
    await act(async () => {
      slowChunk.resolve({ Component: () => <div>Slow Loaded View</div> });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByText('Slow Loaded View')).toBeTruthy();
    const completingBar = screen.getByTestId('route-progress-bar');
    expect(completingBar.getAttribute('data-state')).toBe('completing');
    expect(completingBar.hasAttribute('aria-valuenow')).toBe(false);
    expect(screen.queryByRole('progressbar')).toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(PROGRESS_BAR_TIMING.completionFadeMs);
    });
    expect(screen.queryByTestId('route-progress-bar')).toBeNull();
    expect(PROGRESS_BAR_TIMING.completionFadeMs).toBeLessThanOrEqual(240);

    unmount();
  });

  it('produces zero flash when navigation completes faster than 120ms', async () => {
    const router = createMemoryRouter(
      [
        {
          element: <ShellLayout />,
          children: [
            { path: '/', element: <div>Home View</div> },
            {
              path: '/fast',
              lazy: async () => {
                await new Promise((r) => setTimeout(r, 20));
                return { Component: () => <div>Fast Loaded View</div> };
              },
            },
          ],
        },
      ],
      { initialEntries: ['/'] },
    );

    const { unmount } = render(
      <I18nextProvider i18n={i18n}>
        <RouterProvider router={router} />
      </I18nextProvider>,
    );

    fireEvent.click(screen.getByRole('link', { name: 'Fast Page' }));

    await act(async () => {
      vi.advanceTimersByTime(25);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByText('Fast Loaded View')).toBeTruthy();
    expect(screen.queryByTestId('route-progress-bar')).toBeNull();

    // Advance past 120ms and fade window to ensure no delayed flash occurs
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(screen.queryByTestId('route-progress-bar')).toBeNull();

    unmount();
  });

  it('keeps exactly one bar during rapid clicks and completes cleanly when final route lands', async () => {
    const firstChunk = createDeferred<{ Component: () => React.ReactElement }>();
    const secondChunk = createDeferred<{ Component: () => React.ReactElement }>();

    const router = createMemoryRouter(
      [
        {
          element: <ShellLayout />,
          children: [
            { path: '/', element: <div>Home View</div> },
            { path: '/slow', lazy: async () => firstChunk.promise },
            { path: '/second', lazy: async () => secondChunk.promise },
          ],
        },
      ],
      { initialEntries: ['/'] },
    );

    const { unmount } = render(
      <I18nextProvider i18n={i18n}>
        <RouterProvider router={router} />
      </I18nextProvider>,
    );

    fireEvent.click(screen.getByRole('link', { name: 'Slow Page' }));
    await act(async () => {
      vi.advanceTimersByTime(150);
    });
    expect(document.querySelectorAll('[data-testid="route-progress-bar"]')).toHaveLength(1);

    // Rapid second click cancels first navigation
    fireEvent.click(screen.getByRole('link', { name: 'Second Page' }));
    await act(async () => {
      vi.advanceTimersByTime(150);
    });
    expect(document.querySelectorAll('[data-testid="route-progress-bar"]')).toHaveLength(1);
    expect(screen.getByTestId('route-progress-bar').getAttribute('data-state')).toBe('loading');

    // First chunk resolves late (stale) — second navigation is still pending
    await act(async () => {
      firstChunk.resolve({ Component: () => <div>First View</div> });
      await Promise.resolve();
    });

    // Second chunk resolves — single bar completes and hides
    await act(async () => {
      secondChunk.resolve({ Component: () => <div>Second View</div> });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByText('Second View')).toBeTruthy();
    expect(document.querySelectorAll('[data-testid="route-progress-bar"]')).toHaveLength(1);
    expect(screen.getByTestId('route-progress-bar').getAttribute('data-state')).toBe('completing');

    await act(async () => {
      vi.advanceTimersByTime(PROGRESS_BAR_TIMING.completionFadeMs);
    });
    expect(screen.queryByTestId('route-progress-bar')).toBeNull();

    unmount();
  });

  it('never gets stuck when a lazy route chunk rejects or fails', async () => {
    const brokenChunk = createDeferred<{ Component: () => React.ReactElement }>();
    const consoleErrSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const router = createMemoryRouter(
      [
        {
          element: <ShellLayout />,
          errorElement: <div role="alert">Route Load Failed</div>,
          children: [
            { path: '/', element: <div>Home View</div> },
            { path: '/broken', lazy: async () => brokenChunk.promise },
          ],
        },
      ],
      { initialEntries: ['/'] },
    );

    const { unmount } = render(
      <I18nextProvider i18n={i18n}>
        <RouterProvider router={router} />
      </I18nextProvider>,
    );

    fireEvent.click(screen.getByRole('link', { name: 'Broken Page' }));
    await act(async () => {
      vi.advanceTimersByTime(150);
    });
    expect(screen.getByTestId('route-progress-bar').getAttribute('data-state')).toBe('loading');

    await act(async () => {
      brokenChunk.reject(new Error('Simulated chunk failure'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByRole('alert').textContent).toBe('Route Load Failed');

    await act(async () => {
      vi.advanceTimersByTime(PROGRESS_BAR_TIMING.completionFadeMs);
    });
    expect(screen.queryByTestId('route-progress-bar')).toBeNull();

    consoleErrSpy.mockRestore();
    unmount();
  });

  it('respects prefers-reduced-motion with <= 120ms opacity-only completion and cleans up on unmount', async () => {
    installMatchMedia(true);
    const slowChunk = createDeferred<{ Component: () => React.ReactElement }>();

    const router = createMemoryRouter(
      [
        {
          element: <ShellLayout />,
          children: [
            { path: '/', element: <div>Home View</div> },
            { path: '/slow', lazy: async () => slowChunk.promise },
          ],
        },
      ],
      { initialEntries: ['/'] },
    );

    const { unmount } = render(
      <I18nextProvider i18n={i18n}>
        <RouterProvider router={router} />
      </I18nextProvider>,
    );

    fireEvent.click(screen.getByRole('link', { name: 'Slow Page' }));
    await act(async () => {
      vi.advanceTimersByTime(130);
    });

    const bar = screen.getByTestId('route-progress-bar');
    expect(bar.style.transition).toContain(`${PROGRESS_BAR_TIMING.reducedFadeMs}ms`);
    expect(PROGRESS_BAR_TIMING.reducedFadeMs).toBeLessThanOrEqual(120);

    await act(async () => {
      slowChunk.resolve({ Component: () => <div>Slow Loaded View</div> });
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      vi.advanceTimersByTime(PROGRESS_BAR_TIMING.reducedFadeMs);
    });
    expect(screen.queryByTestId('route-progress-bar')).toBeNull();

    unmount();
  });
});
