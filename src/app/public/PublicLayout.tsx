import { Suspense } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { PageLoader } from '../../components/common/PageLoader';
import { PageTransition } from '../../components/common/PageTransition';
import { Footer } from '../../components/layout/Footer';
import { Header } from '../../components/layout/Header';
import { CartDrawer } from '../../components/cart/CartDrawer';
import { cn } from '../../lib/utils';

export function PublicLayout() {
  const location = useLocation();
  const isHome = location.pathname === '/';

  return (
    <div className="flex min-h-screen flex-col bg-lumex-white text-lumex-graphite">
      <Header />
      <CartDrawer />
      <main
        className={cn(
          'w-full flex-1',
          !isHome && 'mx-auto max-w-[1280px] px-4 py-8 sm:px-6',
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
