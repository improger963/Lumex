import { useState } from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LogOut, Menu } from 'lucide-react';
import { LanguageSwitch } from '../../components/common/LanguageSwitch';
import { PageTransition } from '../../components/common/PageTransition';
import { AdminSidebar } from '../../components/layout/AdminSidebar';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { useLogout } from '../../hooks/useAuth';
import { usePageSeo } from '../../lib/seo';
import { useAuthStore } from '../../store/authStore';

export function AdminLayout() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const role = useAuthStore((s) => s.role);
  const logoutMutation = useLogout();
  const [mobileOpen, setMobileOpen] = useState(false);

  usePageSeo({
    title: t('admin.seoTitle'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  if (!user || (role !== 'admin' && role !== 'manager')) {
    return <Navigate to="/admin/login" replace />;
  }

  const handleLogout = async () => {
    await logoutMutation.mutateAsync();
    navigate('/admin/login', { replace: true });
  };

  const getPageTitle = (pathname: string): string => {
    if (pathname.startsWith('/admin/products/new')) return t('admin.productForm');
    if (pathname.startsWith('/admin/products/')) return t('admin.productForm');
    if (pathname.startsWith('/admin/products')) return t('admin.sidebar.products');
    if (pathname.startsWith('/admin/categories')) return t('admin.sidebar.categories');
    if (pathname.startsWith('/admin/brands')) return t('admin.sidebar.brands');
    if (pathname.startsWith('/admin/orders/')) return t('admin.orderDetail');
    if (pathname.startsWith('/admin/orders')) return t('admin.sidebar.orders');
    if (pathname.startsWith('/admin/coupons')) return t('admin.sidebar.coupons');
    if (pathname.startsWith('/admin/users')) return t('admin.sidebar.users');
    if (pathname.startsWith('/admin/settings')) return t('admin.sidebar.settings');
    return t('admin.sidebar.dashboard');
  };

  const roleLabel =
    role === 'admin' ? t('admin.roleAdmin') : t('admin.roleManager');

  return (
    <div className="flex min-h-screen bg-lumex-white text-lumex-graphite">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-md focus:bg-lumex-amber focus:px-4 focus:py-2 focus:text-small focus:font-semibold focus:text-lumex-graphite focus:shadow-card focus:outline-none focus:ring-2 focus:ring-lumex-graphite"
      >
        {t('accessibility.skipToContent')}
      </a>
      <AdminSidebar mobileOpen={mobileOpen} onMobileOpenChange={setMobileOpen} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header
          data-admin-chrome
          className="flex h-16 items-center justify-between gap-3 border-b border-lumex-mist bg-white px-4 sm:px-6"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="lg:hidden shrink-0"
              onClick={() => setMobileOpen(true)}
              aria-label={t('admin.common.menu')}
            >
              <Menu className="size-5" />
            </Button>
            <p className="truncate font-heading text-base font-semibold text-lumex-graphite sm:text-lg">
              {getPageTitle(location.pathname)}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <div className="hidden items-center gap-2 text-small sm:flex">
              <span className="font-medium text-lumex-graphite">{user.name}</span>
              <Badge variant={role === 'admin' ? 'status' : 'secondary'}>
                {roleLabel}
              </Badge>
            </div>
            <LanguageSwitch />
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void handleLogout()}
              disabled={logoutMutation.isPending}
            >
              <LogOut className="size-4" />
              <span className="hidden sm:inline">{t('auth.logout')}</span>
            </Button>
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 p-4 outline-none sm:p-6">
          <PageTransition key={location.pathname}>
            <Outlet />
          </PageTransition>
        </main>
      </div>
    </div>
  );
}
