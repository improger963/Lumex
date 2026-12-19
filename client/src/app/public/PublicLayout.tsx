import { Suspense, useEffect, useLayoutEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import { PageLoader } from '../../components/common/PageLoader';
import { PageTransition } from '../../components/common/PageTransition';
import { FloatingContactWidget } from '../../components/communication/FloatingContactWidget';
import { AnnouncementBar } from '../../components/layout/AnnouncementBar';
import { Footer } from '../../components/layout/Footer';
import { Header } from '../../components/layout/Header';
import { MobileBottomNav } from '../../components/layout/MobileBottomNav';
import { CartDrawer } from '../../components/cart/CartDrawer';
import { Button } from '../../components/ui/button';
import { useCommunicationSync } from '../../hooks/useCommunication';
import {
  useSeoDefaults,
  useConsent,
  useContentTranslator,
  useMediaUrl,
  useSiteBrand,
  useSiteInfo,
} from '../../hooks/useContent';
import { subscribeSessionExpired } from '../../lib/queryKeys';
import { BrandProvider } from '../../lib/brandContext';
import { resolveLocalized } from '../../lib/richText';
import { crawlerImageUrl, truncateSeoText } from '../../lib/seo';
import { cn } from '../../lib/utils';
import { useRealtimeEvent } from '../../services/realtime';
import type { Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

const COOKIE_CONSENT_KEY = 'lumex_cookie_consent';

function setHeadMeta(attr: 'name' | 'property', key: string, value: string) {
  let meta = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute(attr, key);
    document.head.appendChild(meta);
  }
  meta.content = value;
}

export function PublicLayout() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const lang = useUiStore((s) => s.lang) as Locale;
  const { consent } = useConsent();
  const { siteInfo } = useSiteInfo();
  const { brandName, legalName, taxId, titleTemplate } = useSiteBrand();
  const tr = useContentTranslator();
  const isHome = location.pathname === '/';
  const isAuthPage =
    location.pathname === '/login' ||
    location.pathname === '/register' ||
    location.pathname === '/forgot-password' ||
    location.pathname === '/reset-password' ||
    location.pathname === '/verify-email';

  const hasSupportDock =
    !location.pathname.startsWith('/invoice') &&
    !location.pathname.startsWith('/payment-simulator') &&
    location.pathname !== '/cart' &&
    location.pathname !== '/checkout';

  useCommunicationSync();

  useLayoutEffect(() => {
    const root = document.documentElement;
    let frame = 0;
    let settleFrame = 0;
    const observed = new Set<Element>();
    const clearance = (element: Element | null) => {
      if (!element) return 0;
      const rect = element.getBoundingClientRect();
      return rect.height > 0 ? Math.max(0, window.innerHeight - rect.top) : 0;
    };
    const setPixels = (name: string, value: number) => {
      const next = `${Math.ceil(value)}px`;
      if (root.style.getPropertyValue(name) !== next) root.style.setProperty(name, next);
    };
    const update = () => {
      const layers = document.querySelectorAll<HTMLElement>('[data-fixed-layer]');
      const current = new Set<Element>(layers);
      for (const element of observed) {
        if (!current.has(element)) {
          resizeObserver?.unobserve(element);
          observed.delete(element);
        }
      }
      for (const element of current) {
        if (!observed.has(element)) {
          resizeObserver?.observe(element);
          observed.add(element);
        }
      }
      const stickyHeaders = document.querySelectorAll<HTMLElement>('[data-sticky-header]');
      let stickyHeaderBottom = 0;
      stickyHeaders.forEach((headerEl) => {
        if (!observed.has(headerEl)) {
          resizeObserver?.observe(headerEl);
          observed.add(headerEl);
        }
        const rect = headerEl.getBoundingClientRect();
        if (rect.height > 0 && rect.top <= 24 && rect.bottom > stickyHeaderBottom) {
          stickyHeaderBottom = rect.bottom;
        }
      });
      if (stickyHeaderBottom > 0) {
        setPixels('--lumex-header-offset', stickyHeaderBottom + 16);
      }

      const nav = document.querySelector('[data-fixed-layer="navigation"]');
      setPixels('--lumex-nav-clearance', clearance(nav));
      const purchase = document.querySelector('[data-fixed-layer="purchase"]');
      const actionClearance = Math.max(clearance(nav), clearance(purchase));
      setPixels('--lumex-action-clearance', actionClearance);
      const cookie = document.querySelector('[data-fixed-layer="cookie"]');
      // The banner's own `bottom` is driven by --lumex-action-clearance, so when the
      // purchase bar mounts the banner moves without changing size - and a move is
      // invisible to ResizeObserver, so its rect here can lag one frame behind. Derive
      // the banner's extent from the offset actually applied instead, otherwise the
      // contact dock settles on top of it (same value as the rect when it is fresh).
      const cookieHeight = cookie?.getBoundingClientRect().height ?? 0;
      const cookieExtent = cookieHeight > 0 ? actionClearance + 12 + cookieHeight : 0;
      setPixels('--lumex-floating-bottom', Math.max(actionClearance, cookieExtent) + 12);
      const support = document.querySelector('[data-fixed-layer="support"]');
      setPixels('--lumex-support-height', support?.getBoundingClientRect().height ?? 0);
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        update();
        // A layer that mounts in the same commit only has a measurable box after
        // layout, so a clearance read in this frame can still be 0. Re-measure on the
        // next frame instead of waiting for an unrelated mutation to correct it.
        if (!settleFrame) {
          settleFrame = window.requestAnimationFrame(() => {
            settleFrame = 0;
            update();
          });
        }
      });
    };
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    const mutationObserver = new MutationObserver(schedule);
    mutationObserver.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    update();
    return () => {
      window.cancelAnimationFrame(frame);
      window.cancelAnimationFrame(settleFrame);
      resizeObserver?.disconnect();
      mutationObserver.disconnect();
      window.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
      for (const name of ['--lumex-header-offset', '--lumex-nav-clearance', '--lumex-action-clearance', '--lumex-floating-bottom', '--lumex-support-height']) {
        root.style.removeProperty(name);
      }
    };
  }, [location.pathname]);

  // Apply CMS SEO overrides and brand/media metadata for the current path.
  const { seo: seoDefaults } = useSeoDefaults();
  const defaultOgImageUrl = crawlerImageUrl(
    useMediaUrl(seoDefaults?.ogImageMediaId || siteInfo?.ogImageMediaId),
  );
  const faviconUrl = useMediaUrl(siteInfo?.faviconMediaId);

  useEffect(() => {
    setHeadMeta('property', 'og:site_name', brandName);

    if (faviconUrl) {
      let icon = document.head.querySelector<HTMLLinkElement>('link[rel="icon"]');
      if (!icon) {
        icon = document.createElement('link');
        icon.rel = 'icon';
        document.head.appendChild(icon);
      }
      icon.href = faviconUrl;
    }

    if (defaultOgImageUrl && !location.pathname.startsWith('/product/')) {
      setHeadMeta('property', 'og:image', defaultOgImageUrl);
      setHeadMeta('name', 'twitter:image', defaultOgImageUrl);
    }

    const override = seoDefaults?.overrides.find(
      (item) => item.path === location.pathname,
    );
    if (!override) return;
    const title = resolveLocalized(override.title, lang);
    const description = resolveLocalized(override.description, lang);
    if (title) {
      const safeTitle = truncateSeoText(title, 60);
      document.title = safeTitle;
      setHeadMeta('property', 'og:title', safeTitle);
      setHeadMeta('name', 'twitter:title', safeTitle);
    }
    if (description) {
      const safeDesc = truncateSeoText(description, 155);
      setHeadMeta('name', 'description', safeDesc);
      setHeadMeta('property', 'og:description', safeDesc);
      setHeadMeta('name', 'twitter:description', safeDesc);
    }
  }, [seoDefaults, brandName, defaultOgImageUrl, faviconUrl, location.pathname, lang]);

  useRealtimeEvent('notification.new', (event) => {
    const notif = event.payload.notification;
    if (!notif) return;
    const title = notif.title[lang] || notif.title.hy;
    const description = notif.body[lang] || notif.body.hy;
    toast.info(title, {
      id: `notification-${notif.id}`,
      description,
      ...(notif.linkUrl
        ? {
            action: {
              label: t('comm.bell.openItem'),
              onClick: () => {
                if (notif.linkUrl === '#open-chat') {
                  window.dispatchEvent(new CustomEvent('lumex:open-chat'));
                } else if (notif.linkUrl) {
                  navigate(notif.linkUrl);
                }
              },
            },
          }
        : {}),
    });
  });

  useEffect(() => {
    return subscribeSessionExpired(() => {
      if (location.pathname.startsWith('/account')) {
        const nextTarget = encodeURIComponent(`${location.pathname}${location.search}`);
        navigate(`/login?next=${nextTarget}`, { replace: true });
      }
    });
  }, [location.pathname, location.search, navigate]);

  useEffect(() => {
    const onAppNavigate = (event: Event) => {
      const detail = (event as CustomEvent<{ to?: string }>).detail;
      if (detail?.to && detail.to.startsWith('/') && !detail.to.startsWith('/admin')) {
        navigate(detail.to);
      }
    };
    window.addEventListener('lumex:navigate', onAppNavigate);
    return () => window.removeEventListener('lumex:navigate', onAppNavigate);
  }, [navigate]);

  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [cookieAccepted, setCookieAccepted] = useState(() => {
    if (typeof window === 'undefined') return true;
    return Boolean(window.localStorage.getItem(COOKIE_CONSENT_KEY));
  });

  useEffect(() => {
    const goOnline = () => setIsOffline(false);
    const goOffline = () => setIsOffline(true);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  const handleAcceptCookies = () => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(COOKIE_CONSENT_KEY, 'accepted');
    }
    setCookieAccepted(true);
  };

  const handleDeclineCookies = () => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(COOKIE_CONSENT_KEY, 'declined');
    }
    setCookieAccepted(true);
  };

  return (
    <div className="flex min-h-dvh flex-col bg-bg-page text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-(--lumex-z-skip-link) focus:rounded-control focus:bg-graphite-900 focus:px-4 focus:py-2 focus:text-small focus:font-semibold focus:text-white focus:shadow-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
      >
        {t('accessibility.skipToContent')}
      </a>
      {isOffline && (
        <div
          role="status"
          className="no-print flex items-center justify-center gap-2 border-b border-status-warning/35 bg-status-warning/15 px-4 py-2 text-center text-caption font-medium text-ink"
        >
          <WifiOff className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{t('trust.offlineNotice')}</span>
        </div>
      )}
      <Header />
      <AnnouncementBar />
      <CartDrawer />
      <main
        id="main-content"
        tabIndex={-1}
        className={cn(
          'w-full flex-1 outline-none',
          // Reserve the same height as the route fallback (PageLoader) so a short
          // page does not pull the tall footer up into the viewport after the
          // lazy chunk resolves - that swap was the source of the cart/checkout CLS.
          !isHome && 'min-h-[calc(100dvh-4rem)]',
          !isHome && !isAuthPage && 'lumex-container py-6 md:py-8 lg:py-10',
          !isHome && !isAuthPage && hasSupportDock && 'lumex-support-page',
        )}
      >
        <PageTransition key={location.pathname.startsWith('/account') ? '/account' : location.pathname}>
          <Suspense fallback={<PageLoader />}>
            <BrandProvider value={{ brandName, legalName, taxId, titleTemplate }}>
              <Outlet />
            </BrandProvider>
          </Suspense>
        </PageTransition>
      </main>
      <Footer />
      <MobileBottomNav />
      <FloatingContactWidget />

      {!cookieAccepted && (
        <div
          data-fixed-layer="cookie"
          style={{ bottom: 'calc(max(var(--lumex-action-clearance, 0px), env(safe-area-inset-bottom, 0px)) + 12px)' }}
          role="region"
          aria-label={tr(consent?.cookieBanner.title, t('trust.cookieDetails'))}
          className="no-print fixed right-4 left-4 z-40 mx-auto flex max-h-[55dvh] max-w-2xl flex-col gap-3 overflow-y-auto overscroll-contain rounded-card border border-border-subtle bg-surface p-4 text-ink shadow-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-caption leading-relaxed text-ink-muted">
            {tr(consent?.cookieBanner.text, t('trust.cookieText'))}{' '}
            <Link
              to={consent?.cookieBanner.policyLink?.trim() || '/legal/privacy'}
              className="font-semibold text-lime-700 underline decoration-lime-700/40 underline-offset-4 hover:text-lime-700"
            >
              {t('trust.cookieDetails')}
            </Link>
          </p>
          <div className="flex shrink-0 gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={handleDeclineCookies}
              className="min-h-11"
            >
              {tr(consent?.cookieBanner.rejectLabel, t('common.cancel'))}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleAcceptCookies}
              className="min-h-11"
            >
              {tr(consent?.cookieBanner.acceptLabel, t('trust.cookieAccept'))}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

