import { Suspense, useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { WifiOff } from 'lucide-react';
import { PageLoader } from '../../components/common/PageLoader';
import { PageTransition } from '../../components/common/PageTransition';
import { Footer } from '../../components/layout/Footer';
import { Header } from '../../components/layout/Header';
import { CartDrawer } from '../../components/cart/CartDrawer';
import { Button } from '../../components/ui/button';
import { cn } from '../../lib/utils';

const COOKIE_CONSENT_KEY = 'lumex_cookie_consent';

export function PublicLayout() {
  const { t } = useTranslation();
  const location = useLocation();
  const isHome = location.pathname === '/';
  const isAuthPage =
    location.pathname === '/login' ||
    location.pathname === '/register' ||
    location.pathname === '/forgot-password';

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

  return (
    <div className="flex min-h-screen flex-col bg-alabaster-50 text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-md focus:bg-obsidian-950 focus:px-4 focus:py-2 focus:text-small focus:font-semibold focus:text-alabaster-50 focus:shadow-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
      >
        {t('accessibility.skipToContent')}
      </a>
      {isOffline && (
        <div
          role="status"
          className="no-print flex items-center justify-center gap-2 border-b border-status-warning/40 bg-status-warning/15 px-4 py-2 text-center text-caption font-medium text-ink"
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
          !isHome && !isAuthPage && 'mx-auto max-w-[1360px] px-4 py-10 sm:px-6',
        )}
      >
        <PageTransition key={location.pathname}>
          <Suspense fallback={<PageLoader />}>
            <Outlet />
          </Suspense>
        </PageTransition>
      </main>
      <Footer />

      {!cookieAccepted && (
        <div
          role="region"
          aria-label={t('trust.cookieDetails')}
          className="no-print fixed right-4 bottom-4 left-4 z-50 mx-auto flex max-w-2xl flex-col gap-3 rounded-md border border-obsidian-800 bg-obsidian-950 p-4 text-alabaster-50 shadow-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-caption leading-relaxed text-alabaster-200">
            {t('trust.cookieText')}{' '}
            <Link
              to="/legal/privacy"
              className="underline decoration-emerald-500 underline-offset-4 hover:text-alabaster-50"
            >
              {t('trust.cookieDetails')}
            </Link>
          </p>
          <Button
            type="button"
            size="sm"
            onClick={handleAcceptCookies}
            className="shrink-0 bg-emerald-600 text-alabaster-50 hover:bg-emerald-500"
          >
            {t('trust.cookieAccept')}
          </Button>
        </div>
      )}
    </div>
  );
}
