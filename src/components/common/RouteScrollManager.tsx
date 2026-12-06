import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowUp } from 'lucide-react';
import { useLumexReducedMotion } from '../../lib/motion';
import { cn } from '../../lib/utils';

const scrollPositionCache = new Map<string, number>();

function instantScrollTo(y: number) {
  window.scrollTo({ top: y, left: 0, behavior: 'instant' as ScrollBehavior });
}

function scrollToHashTarget(hash: string, smooth: boolean): boolean {
  const id = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!id) return false;
  const decoded = decodeURIComponent(id);
  const target =
    document.getElementById(decoded) ??
    document.querySelector(`[name="${CSS.escape(decoded)}"]`);
  if (!target) return false;

  target.scrollIntoView({
    behavior: smooth ? 'smooth' : ('instant' as ScrollBehavior),
    block: 'start',
  });
  return true;
}

export function RouteScrollManager() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const prefersReduced = useLumexReducedMotion();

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

  // Continuously record current route's vertical scroll offset before navigation
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId = 0;

    const record = () => {
      scrollPositionCache.set(location.key, window.scrollY);
    };

    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        record();
      });
    };

    record();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      record();
      window.removeEventListener('scroll', onScroll);
    };
  }, [location.key]);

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

    // Hash anchor navigation (#section)
    if (location.hash) {
      if (scrollToHashTarget(location.hash, !prefersReduced)) {
        return;
      }
      let attempts = 0;
      let rafId = 0;
      const retryHash = () => {
        attempts += 1;
        if (scrollToHashTarget(location.hash, !prefersReduced) || attempts >= 24) {
          return;
        }
        rafId = window.requestAnimationFrame(retryHash);
      };
      rafId = window.requestAnimationFrame(retryHash);
      return () => window.cancelAnimationFrame(rafId);
    }

    // Back / Forward (POP): restore saved scroll position cleanly once lazy route height settles
    if (navigationType === 'POP') {
      const targetY = scrollPositionCache.get(location.key) ?? 0;
      if (targetY <= 0) {
        instantScrollTo(0);
        return;
      }

      let attempts = 0;
      let rafId = 0;
      const restore = () => {
        attempts += 1;
        const maxScrollable = Math.max(
          0,
          document.documentElement.scrollHeight - window.innerHeight,
        );
        if (maxScrollable >= targetY - 12 || attempts >= 30) {
          instantScrollTo(Math.min(targetY, maxScrollable || targetY));
          return;
        }
        rafId = window.requestAnimationFrame(restore);
      };

      restore();
      return () => window.cancelAnimationFrame(rafId);
    }

    // Same pathname with changed search query (e.g. catalog sidebar checkboxes, sort):
    // Keep user in place — explicit pagination controls handle their own scroll-to-top.
    if (isSamePath && !isSameSearch) {
      return;
    }

    // Forward route change (or clicking same nav/footer link with identical search):
    // Immediately reset to (0, 0) synchronously before paint.
    instantScrollTo(0);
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
    prefersReduced,
  ]);

  return <BackToTopButton />;
}

function BackToTopButton() {
  const { t } = useTranslation();
  const location = useLocation();
  const prefersReduced = useLumexReducedMotion();
  const [visible, setVisible] = useState(false);
  // Mirrors the FloatingContactWidget offsets: the mobile dock clears the
  // bottom nav (74px) and, on funnel routes, the sticky primary bar too (148px).
  const hasStickyBar =
    location.pathname.startsWith('/product/') ||
    location.pathname === '/cart' ||
    location.pathname === '/checkout';

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId = 0;

    const update = () => {
      const next = window.scrollY > 560;
      setVisible((prev) => (prev === next ? prev : next));
    };

    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        update();
      });
    };

    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  const handleClick = () => {
    window.scrollTo({
      top: 0,
      left: 0,
      behavior: prefersReduced ? 'auto' : 'smooth',
    });
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={t('accessibility.backToTop')}
      title={t('accessibility.backToTop')}
      tabIndex={visible ? 0 : -1}
      aria-hidden={!visible}
      className={cn(
        // Stacks above the mobile bottom nav, the sticky CTA bar and the
        // floating contact dock; from md up the nav is gone, so it returns to
        // the corner.
        'no-print fixed right-5 z-30 flex size-11 items-center justify-center rounded-control border border-border-subtle bg-surface/95 text-ink shadow-2 backdrop-blur-md transition-all duration-200 hover:border-emerald-600 hover:bg-emerald-600 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 md:bottom-5',
        hasStickyBar
          ? 'bottom-[calc(12.75rem+env(safe-area-inset-bottom,0px))]'
          : 'bottom-[calc(8.25rem+env(safe-area-inset-bottom,0px))]',
        visible
          ? 'translate-y-0 opacity-100 pointer-events-auto'
          : 'translate-y-3 opacity-0 pointer-events-none',
      )}
    >
      <ArrowUp className="size-5" aria-hidden="true" />
    </button>
  );
}
