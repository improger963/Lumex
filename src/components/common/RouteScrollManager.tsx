import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowUp } from 'lucide-react';
import { useVirtualKeyboardOpen } from '../../hooks/useVirtualKeyboardOpen';
import { useLumexReducedMotion } from '../../lib/motion';
import { cn } from '../../lib/utils';

type SavedScrollState = {
  y: number;
  anchorKey?: string;
  anchorViewportTop?: number;
  focusHref?: string;
  containers: Record<string, number>;
};

const MAX_SCROLL_CACHE_ENTRIES = 100;
const scrollPositionCache = new Map<string, SavedScrollState>();

export function resetRouteScrollCache() {
  scrollPositionCache.clear();
}

function setCachedScrollState(key: string, value: SavedScrollState) {
  if (scrollPositionCache.has(key)) {
    scrollPositionCache.delete(key);
  }
  scrollPositionCache.set(key, value);
  if (scrollPositionCache.size > MAX_SCROLL_CACHE_ENTRIES) {
    const oldestKey = scrollPositionCache.keys().next().value;
    if (oldestKey !== undefined) {
      scrollPositionCache.delete(oldestKey);
    }
  }
}

function getOrCreateCacheEntry(key: string): SavedScrollState {
  const existing = scrollPositionCache.get(key);
  if (existing) {
    return existing;
  }
  const initial: SavedScrollState = { y: 0, containers: {} };
  setCachedScrollState(key, initial);
  return initial;
}

function instantScrollTo(y: number) {
  window.scrollTo({ top: Math.max(0, y), left: 0, behavior: 'instant' as ScrollBehavior });
}

function getStickyHeaderOffsetPx(): number {
  if (typeof document === 'undefined') return 96;
  const headers = document.querySelectorAll<HTMLElement>('[data-sticky-header]');
  let maxBottom = 0;
  headers.forEach((el) => {
    const rect = el.getBoundingClientRect();
    if (rect.height > 0 && rect.top <= 24 && rect.bottom > maxBottom) {
      maxBottom = rect.bottom;
    }
  });
  if (maxBottom > 0) return Math.ceil(maxBottom);

  const cssValue = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue('--lumex-header-offset'),
  );
  return Number.isFinite(cssValue) && cssValue > 0 ? cssValue : 96;
}

function findHashTarget(hash: string): HTMLElement | null {
  const id = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!id) return null;
  let decoded = id;
  try {
    decoded = decodeURIComponent(id);
  } catch {
    decoded = id;
  }
  const byId = document.getElementById(decoded);
  if (byId) return byId;
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return document.querySelector<HTMLElement>(`[name="${CSS.escape(decoded)}"]`);
  }
  return document.querySelector<HTMLElement>(`[name="${decoded.replace(/"/g, '\\"')}"]`);
}

function scrollToHashTarget(hash: string, smooth: boolean): boolean {
  const target = findHashTarget(hash);
  if (!target) return false;

  const headerOffset = getStickyHeaderOffsetPx() + 12;
  const rect = target.getBoundingClientRect();
  const targetTop = Math.max(0, Math.round(rect.top + window.scrollY - headerOffset));
  window.scrollTo({
    top: targetTop,
    left: 0,
    behavior: smooth ? 'smooth' : ('instant' as ScrollBehavior),
  });
  return true;
}

function captureContainersSnapshot(): Record<string, number> {
  const containers: Record<string, number> = {};
  if (typeof document === 'undefined') return containers;
  const elements = document.querySelectorAll<HTMLElement>('[data-scroll-restore-id]');
  elements.forEach((el) => {
    const id = el.getAttribute('data-scroll-restore-id');
    if (id) {
      containers[id] = el.scrollTop;
    }
  });
  return containers;
}

function findAnchorElement(anchorKey: string): HTMLElement | null {
  if (!anchorKey || typeof document === 'undefined') return null;
  const escaped =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(anchorKey)
      : anchorKey.replace(/"/g, '\\"');
  return document.querySelector<HTMLElement>(`[data-scroll-anchor="${escaped}"]`);
}

export function RouteScrollManager() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const prefersReduced = useLumexReducedMotion();
  const reducedMotionRef = useRef(prefersReduced);
  reducedMotionRef.current = prefersReduced;
  const [backToTopVisible, setBackToTopVisible] = useState(false);

  const locationKeyRef = useRef(location.key);
  locationKeyRef.current = location.key;

  const prevLocationRef = useRef({
    key: location.key,
    pathname: location.pathname,
    search: location.search,
  });

  // Disable native browser scroll restoration so React Router + lazy chunks never fight
  useEffect(() => {
    if (typeof window === 'undefined' || !('scrollRestoration' in window.history)) {
      return;
    }
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    return () => {
      window.history.scrollRestoration = previous;
    };
  }, []);

  // Single global passive capture scroll listener for BOTH route restoration and BackToTop visibility,
  // plus a single capture click listener to remember clicked item anchors (cards/rows) prior to navigation.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    let rafId = 0;

    const updateBackToTop = () => {
      const next = window.scrollY > window.innerHeight;
      setBackToTopVisible((prev) => (prev === next ? prev : next));
    };

    const recordScrollTarget = (target: EventTarget | null) => {
      const entry = getOrCreateCacheEntry(locationKeyRef.current);
      entry.y = window.scrollY;
      if (target instanceof HTMLElement) {
        const restoreId = target.getAttribute('data-scroll-restore-id');
        if (restoreId) {
          entry.containers[restoreId] = target.scrollTop;
        }
      }
      setCachedScrollState(locationKeyRef.current, entry);
    };

    const onScrollCapture = (event: Event) => {
      recordScrollTarget(event.target);
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        updateBackToTop();
      });
    };

    const onClickCapture = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchorEl = target.closest<HTMLElement>('[data-scroll-anchor]');
      const entry = getOrCreateCacheEntry(locationKeyRef.current);
      entry.y = window.scrollY;
      const containerSnapshot = captureContainersSnapshot();
      for (const [id, top] of Object.entries(containerSnapshot)) {
        entry.containers[id] = top;
      }
      if (anchorEl) {
        const anchorKey = anchorEl.getAttribute('data-scroll-anchor');
        if (anchorKey) {
          entry.anchorKey = anchorKey;
          entry.anchorViewportTop = anchorEl.getBoundingClientRect().top;
          const link = target.closest<HTMLAnchorElement>('a[href]');
          entry.focusHref =
            event.detail === 0 && link && link === document.activeElement
              ? link.getAttribute('href') ?? undefined
              : undefined;
        }
      }
      setCachedScrollState(locationKeyRef.current, entry);
    };

    updateBackToTop();
    window.addEventListener('scroll', onScrollCapture, { passive: true, capture: true });
    document.addEventListener('click', onClickCapture, { passive: true, capture: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScrollCapture, true);
      document.removeEventListener('click', onClickCapture, true);
    };
  }, []);

  // Synchronously position scroll BEFORE paint on route transition
  useLayoutEffect(() => {
    if (typeof window === 'undefined') return;

    const prev = prevLocationRef.current;
    const isSamePath = location.pathname === prev.pathname;
    const isSameSearch = location.search === prev.search;

    prevLocationRef.current = {
      key: location.key,
      pathname: location.pathname,
      search: location.search,
    };

    // Hash anchor navigation (#section) accounting for sticky header offset
    const saved = navigationType === 'POP' ? scrollPositionCache.get(location.key) : undefined;
    if (location.hash && !saved) {
      const scrollToAnchor = () => scrollToHashTarget(
        location.hash,
        isSamePath && navigationType === 'PUSH' && !reducedMotionRef.current,
      );
      if (scrollToAnchor()) {
        return;
      }
      let attempts = 0;
      let rafId = 0;
      const retryHash = () => {
        attempts += 1;
        if (scrollToAnchor() || attempts >= 30) {
          return;
        }
        rafId = window.requestAnimationFrame(retryHash);
      };
      rafId = window.requestAnimationFrame(retryHash);
      return () => {
        if (rafId) window.cancelAnimationFrame(rafId);
      };
    }

    // Back / Forward (POP): restore saved scroll position, item anchor, and scrollable containers cleanly
    if (navigationType === 'POP') {
      const targetY = saved?.y ?? 0;
      const savedContainers = saved?.containers ?? {};
      const pendingContainerIds = new Set(
        Object.entries(savedContainers)
          .filter(([, top]) => top > 0)
          .map(([id]) => id),
      );

      let windowDone = targetY <= 0 && !saved?.anchorKey;
      if (targetY <= 0 && !saved?.anchorKey) {
        instantScrollTo(0);
      }

      if (windowDone && pendingContainerIds.size === 0) {
        return;
      }

      let attempts = 0;
      let rafId = 0;
      const restoredContainerTargets = new Map<string, number>();

      const restoreAll = () => {
        attempts += 1;

        // 1) Restore internal scrollable containers (e.g. DataTable with 1000+ virtualized rows)
        if (pendingContainerIds.size > 0) {
          for (const id of Array.from(pendingContainerIds)) {
            const desiredTop = savedContainers[id] ?? 0;
            const escaped =
              typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
                ? CSS.escape(id)
                : id.replace(/"/g, '\\"');
            const containerEl = document.querySelector<HTMLElement>(
              `[data-scroll-restore-id="${escaped}"]`,
            );
            if (!containerEl) continue;

            const maxContainerScroll = Math.max(
              0,
              containerEl.scrollHeight - containerEl.clientHeight,
            );
            if (maxContainerScroll >= desiredTop - 8 || attempts >= 45) {
              const finalTop =
                maxContainerScroll > 0
                  ? Math.min(desiredTop, maxContainerScroll)
                  : desiredTop;
              containerEl.scrollTop = finalTop;
              containerEl.dispatchEvent(new Event('scroll'));
              restoredContainerTargets.set(id, finalTop);
              pendingContainerIds.delete(id);
            }
          }
        }

        // 2) Restore main window scroll position or clicked item anchor
        if (!windowDone) {
          const maxScrollable = Math.max(
            0,
            document.documentElement.scrollHeight - window.innerHeight,
          );
          const anchorEl = saved?.anchorKey ? findAnchorElement(saved.anchorKey) : null;

          const canRestorePixels = !saved?.focusHref && maxScrollable >= targetY - 8;
          if (canRestorePixels || anchorEl || attempts >= 45) {
            const clampedTargetY = maxScrollable > 0 ? Math.min(targetY, maxScrollable) : targetY;
            instantScrollTo(clampedTargetY);

            if (anchorEl && typeof saved?.anchorViewportTop === 'number') {
              const rect = anchorEl.getBoundingClientRect();
              if (rect.height > 0) {
                const desiredFromAnchor = Math.max(
                  0,
                  Math.round(window.scrollY + (rect.top - saved.anchorViewportTop)),
                );
                const clampedAnchorY =
                  maxScrollable > 0 ? Math.min(desiredFromAnchor, maxScrollable) : desiredFromAnchor;
                if (Math.abs(clampedAnchorY - window.scrollY) > 4) {
                  instantScrollTo(clampedAnchorY);
                }
              }
            }
            if (anchorEl && saved?.focusHref && document.activeElement === document.body) {
              const link = Array.from(anchorEl.querySelectorAll('a[href]')).find(
                (candidate) => candidate.getAttribute('href') === saved.focusHref,
              );
              if (link instanceof HTMLElement) link.focus({ preventScroll: true });
            }
            windowDone = true;
          }
        }

        if ((windowDone && pendingContainerIds.size === 0) || attempts >= 45) {
          // Sibling/child layout effects (e.g. @tanstack/react-virtual) attach their scroll
          // listeners after RouteScrollManager's own useLayoutEffect. Dispatch a post-commit
          // frame scroll event so virtualized containers synchronize immediately.
          if (restoredContainerTargets.size > 0) {
            rafId = window.requestAnimationFrame(() => {
              rafId = 0;
              restoredContainerTargets.forEach((finalTop, id) => {
                const escaped =
                  typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
                    ? CSS.escape(id)
                    : id.replace(/"/g, '\\"');
                const containerEl = document.querySelector<HTMLElement>(
                  `[data-scroll-restore-id="${escaped}"]`,
                );
                if (!containerEl) return;
                if (Math.abs(containerEl.scrollTop - finalTop) > 1) {
                  containerEl.scrollTop = finalTop;
                }
                containerEl.dispatchEvent(new Event('scroll'));
              });
            });
          }
          return;
        }
        rafId = window.requestAnimationFrame(restoreAll);
      };

      restoreAll();
      return () => {
        if (rafId) window.cancelAnimationFrame(rafId);
      };
    }

    // Same pathname with changed search query (e.g. catalog sidebar checkboxes, sort):
    // Keep user in place — explicit pagination controls handle their own scroll-to-top.
    if (isSamePath && !isSameSearch) {
      return;
    }

    // Forward route change (or clicking same nav/footer link with identical search):
    // Immediately reset to (0, 0) synchronously before paint.
    instantScrollTo(0);
    setBackToTopVisible(false);
    const guardRaf = window.requestAnimationFrame(() => {
      if (window.scrollY > 0 && !location.hash) {
        instantScrollTo(0);
      }
    });

    return () => window.cancelAnimationFrame(guardRaf);
  }, [
    location.key,
    location.pathname,
    location.search,
    location.hash,
    navigationType,
  ]);

  return <BackToTopButton visible={backToTopVisible} />;
}

function BackToTopButton({ visible }: { visible: boolean }) {
  const { t } = useTranslation();
  const prefersReduced = useLumexReducedMotion();
  const keyboardOpen = useVirtualKeyboardOpen();
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  const shouldShow = visible && !keyboardOpen;

  useEffect(() => {
    if (!shouldShow && buttonRef.current && document.activeElement === buttonRef.current) {
      buttonRef.current.blur();
    }
  }, [shouldShow]);

  const handleClick = () => {
    if (buttonRef.current && document.activeElement === buttonRef.current) {
      buttonRef.current.blur();
    }
    window.scrollTo({
      top: 0,
      left: 0,
      behavior: prefersReduced ? 'auto' : 'smooth',
    });
  };

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={handleClick}
      aria-label={t('accessibility.backToTop')}
      title={t('accessibility.backToTop')}
      tabIndex={shouldShow ? 0 : -1}
      aria-hidden={!shouldShow}
      style={{
        bottom:
          'calc(max(var(--lumex-floating-bottom, 16px), env(safe-area-inset-bottom, 0px)) + var(--lumex-support-height, 0px) + 12px)',
      }}
      className={cn(
        'lumex-back-to-top no-print fixed right-4 z-(--lumex-z-sticky) flex size-11 items-center justify-center rounded-control border border-border-subtle bg-surface/95 text-ink shadow-2 backdrop-blur-md transition-[opacity,transform,background-color] duration-(--motion-hover) motion-reduce:transition-none motion-reduce:transform-none hover:border-emerald-600 hover:bg-emerald-600 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600',
        shouldShow
          ? 'translate-y-0 opacity-100 pointer-events-auto'
          : 'translate-y-3 opacity-0 pointer-events-none',
      )}
    >
      <ArrowUp className="size-5" aria-hidden="true" />
    </button>
  );
}
