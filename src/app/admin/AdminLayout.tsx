import { useMemo, useState } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bell, LogOut, Menu } from 'lucide-react';
import {
  AdminBreadcrumb,
  type AdminBreadcrumbItem,
} from '../../components/admin/AdminBreadcrumb';
import { LanguageSwitch } from '../../components/common/LanguageSwitch';
import { PageTransition } from '../../components/common/PageTransition';
import { AdminSidebar } from '../../components/layout/AdminSidebar';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { useAdminStats } from '../../features/admin';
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
  const statsQuery = useAdminStats();
  const [mobileOpen, setMobileOpen] = useState(false);

  usePageSeo({
    title: t('admin.seoTitle'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  const getPageTitle = (pathname: string): string => {
    if (pathname.startsWith('/admin/products/new')) return t('admin.products.form.newTitle');
    if (pathname.startsWith('/admin/products/')) return t('admin.products.form.editTitle');
    if (pathname.startsWith('/admin/products')) return t('admin.sidebar.products');
    if (pathname.startsWith('/admin/categories')) return t('admin.sidebar.categories');
    if (pathname.startsWith('/admin/brands')) return t('admin.sidebar.brands');
    if (pathname.startsWith('/admin/orders/')) return t('admin.orderDetail');
    if (pathname.startsWith('/admin/orders')) return t('admin.sidebar.orders');
    if (pathname.startsWith('/admin/discounts')) return t('admin.sidebar.discounts');
    if (pathname.startsWith('/admin/coupons')) return t('admin.sidebar.coupons');
    if (pathname.startsWith('/admin/users')) return t('admin.sidebar.users');
    if (pathname.startsWith('/admin/settings')) return t('admin.sidebar.settings');
    return t('admin.sidebar.dashboard');
  };

  const breadcrumbs = useMemo<AdminBreadcrumbItem[]>(() => {
    const pathname = location.pathname;
    if (pathname === '/admin' || pathname === '/admin/') {
      return [];
    }
    const items: AdminBreadcrumbItem[] = [
      { label: t('admin.sidebar.dashboard'), to: '/admin' },
    ];
    if (pathname.startsWith('/admin/products/new')) {
      items.push({ label: t('admin.sidebar.products'), to: '/admin/products' });
      items.push({ label: t('admin.products.form.newTitle') });
    } else if (pathname.startsWith('/admin/products/')) {
      items.push({ label: t('admin.sidebar.products'), to: '/admin/products' });
      items.push({ label: t('admin.products.form.editTitle') });
    } else if (pathname.startsWith('/admin/orders/')) {
      items.push({ label: t('admin.sidebar.orders'), to: '/admin/orders' });
      items.push({ label: t('admin.orderDetail') });
    } else {
      items.push({ label: getPageTitle(pathname) });
    }
    return items;
  }, [location.pathname, t]);

  if (!user || (role !== 'admin' && role !== 'manager')) {
    return <Navigate to="/admin/login" replace />;
  }

  const handleLogout = async () => {
    await logoutMutation.mutateAsync();
    navigate('/admin/login', { replace: true });
  };

  const roleLabel =
    role === 'admin' ? t('admin.roleAdmin') : t('admin.roleManager');
  const lowStockCount = statsQuery.data?.products.lowStock ?? 0;
  const notificationTitle =
    lowStockCount > 0
      ? t('admin.notifications.lowStock', { count: lowStockCount })
      : t('admin.notifications.allGood');

  return (
    <div className="flex min-h-screen bg-lumex-white text-lumex-graphite">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-md focus:bg-lumex-graphite focus:px-4 focus:py-2 focus:text-small focus:font-semibold focus:text-white focus:shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint-deep"
      >
        {t('accessibility.skipToContent')}
      </a>
      <AdminSidebar mobileOpen={mobileOpen} onMobileOpenChange={setMobileOpen} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header
          data-admin-chrome
          className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-lumex-mist/85 bg-lumex-white/85 px-4 backdrop-blur-xl sm:px-6"
        >
          <div className="flex min-w-0 items-center gap-3">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="shrink-0 lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label={t('admin.common.menu')}
            >
              <Menu className="size-5" />
            </Button>
            <div className="min-w-0">
              <p className="truncate font-serif text-xl font-medium tracking-[-0.015em] text-lumex-graphite sm:text-2xl">
                {getPageTitle(location.pathname)}
              </p>
              {breadcrumbs.length > 0 && (
                <AdminBreadcrumb items={breadcrumbs} className="hidden sm:block" />
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <Button
              variant="ghost"
              size="icon-sm"
              className="relative"
              nativeButton={false}
              render={
                <Link
                  to="/admin/products?stock=low"
                  title={notificationTitle}
                  aria-label={`${t('admin.notifications.label')}: ${notificationTitle}`}
                />
              }
            >
              <Bell className="size-4 text-lumex-stone" aria-hidden="true" />
              {lowStockCount > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute top-1.5 right-1.5 size-2 rounded-full bg-lumex-mint ring-2 ring-lumex-white"
                />
              )}
            </Button>

            <div className="hidden items-center gap-2 text-small md:flex">
              <span className="font-medium text-lumex-graphite">{user.name}</span>
              <Badge variant={role === 'admin' ? 'default' : 'secondary'}>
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
              <LogOut className="size-4" aria-hidden="true" />
              <span className="hidden sm:inline">{t('auth.logout')}</span>
            </Button>
          </div>
        </header>
        <main
          id="main-content"
          tabIndex={-1}
          className="min-w-0 flex-1 outline-none"
        >
          <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
            <PageTransition key={location.pathname}>
              <Outlet />
            </PageTransition>
          </div>
        </main>
      </div>
    </div>
  );
}
