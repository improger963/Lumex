import { Suspense, useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import { PageLoader } from '../../components/common/PageLoader';
import { PageTransition } from '../../components/common/PageTransition';
import { FloatingContactWidget } from '../../components/communication/FloatingContactWidget';
import { Footer } from '../../components/layout/Footer';
import { Header } from '../../components/layout/Header';
import { MobileBottomNav } from '../../components/layout/MobileBottomNav';
import { CartDrawer } from '../../components/cart/CartDrawer';
import { Button } from '../../components/ui/button';
import { useCommunicationSync } from '../../hooks/useCommunication';
import { subscribeSessionExpired } from '../../lib/queryKeys';
import { cn } from '../../lib/utils';
import { useRealtimeEvent } from '../../services/realtime';
import type { Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

const COOKIE_CONSENT_KEY = 'lumex_cookie_consent';

export function PublicLayout() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const lang = useUiStore((s) => s.lang) as Locale;
  const isHome = location.pathname === '/';
  const isAuthPage =
    location.pathname === '/login' ||
    location.pathname === '/register' ||
    location.pathname === '/forgot-password';

  useCommunicationSync();

  useRealtimeEvent('notification.new', (event) => {
    const notif = event.payload.notification;
    if (!notif) return;
    const title = notif.title[lang] || notif.title.hy;
    const description = notif.body[lang] || notif.body.hy;
    toast.info(title, {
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
  const [cookieBannerEl, setCookieBannerEl] = useState<HTMLDivElement | null>(
    null,
  );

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
    setCookieBannerEl(null);
  };

  return (
    <div className="flex min-h-dvh flex-col bg-bg-page text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-control focus:bg-obsidian-900 focus:px-4 focus:py-2 focus:text-small focus:font-semibold focus:text-white focus:shadow-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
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
      <CartDrawer />
      <main
        id="main-content"
        tabIndex={-1}
        className={cn(
          'w-full flex-1 outline-none',
          !isHome && !isAuthPage && 'lumex-container py-[clamp(1.5rem,3vw,2.5rem)]',
        )}
      >
        <PageTransition key={location.pathname}>
          <Suspense fallback={<PageLoader />}>
            <Outlet />
          </Suspense>
        </PageTransition>
      </main>
      <Footer />
      <MobileBottomNav />
      <FloatingContactWidget
        cookieBannerEl={cookieAccepted ? null : cookieBannerEl}
      />

      {!cookieAccepted && (
        <div
          ref={setCookieBannerEl}
          role="region"
          aria-label={t('trust.cookieDetails')}
          className="no-print fixed right-4 bottom-[74px] left-4 z-30 mx-auto flex max-w-2xl flex-col gap-3 rounded-card border border-border-subtle bg-surface p-4 text-ink shadow-3 sm:flex-row sm:items-center sm:justify-between md:bottom-4 md:z-50"
        >
          <p className="text-caption leading-relaxed text-ink-muted">
            {t('trust.cookieText')}{' '}
            <Link
              to="/legal/privacy"
              className="font-semibold text-emerald-700 underline decoration-emerald-600/40 underline-offset-4 hover:text-emerald-800"
            >
              {t('trust.cookieDetails')}
            </Link>
          </p>
          <Button
            type="button"
            size="sm"
            onClick={handleAcceptCookies}
            className="min-h-11 shrink-0 sm:min-h-10"
          >
            {t('trust.cookieAccept')}
          </Button>
        </div>
      )}
    </div>
  );
}

