import { Suspense } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PageLoader } from '../../components/common/PageLoader';
import { PageTransition } from '../../components/common/PageTransition';
import { Footer } from '../../components/layout/Footer';
import { Header } from '../../components/layout/Header';
import { CartDrawer } from '../../components/cart/CartDrawer';
import { cn } from '../../lib/utils';

export function PublicLayout() {
  const { t } = useTranslation();
  const location = useLocation();
  const isHome = location.pathname === '/';
  const isAuthPage =
    location.pathname === '/login' ||
    location.pathname === '/register' ||
    location.pathname === '/forgot-password';

  return (
    <div className="flex min-h-screen flex-col bg-lumex-white text-lumex-graphite">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-md focus:bg-lumex-amber focus:px-4 focus:py-2 focus:text-small focus:font-semibold focus:text-lumex-graphite focus:shadow-card focus:outline-none focus:ring-2 focus:ring-lumex-graphite"
      >
        {t('accessibility.skipToContent')}
      </a>
      <Header />
      <CartDrawer />
      <main
        id="main-content"
        tabIndex={-1}
        className={cn(
          'w-full flex-1 outline-none',
          !isHome && !isAuthPage && 'mx-auto max-w-[1280px] px-4 py-8 sm:px-6',
        )}
      >
        <PageTransition key={location.pathname}>
          <Suspense fallback={<PageLoader />}>
            <Outlet />
          </Suspense>
        </PageTransition>
      </main>
      <Footer />
    </div>
  );
}
