import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LogOut } from 'lucide-react';
import { LanguageSwitch } from '../../components/common/LanguageSwitch';
import { PageTransition } from '../../components/common/PageTransition';
import { AdminSidebar } from '../../components/layout/AdminSidebar';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { useLogout } from '../../hooks/useAuth';
import { useAuthStore } from '../../store/authStore';

export function AdminLayout() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const role = useAuthStore((s) => s.role);
  const logoutMutation = useLogout();

  if (!user || (role !== 'admin' && role !== 'manager')) {
    return <Navigate to="/admin/login" replace />;
  }

  const handleLogout = async () => {
    await logoutMutation.mutateAsync();
    navigate('/admin/login', { replace: true });
  };

  const getPageTitle = (pathname: string): string => {
    if (pathname.startsWith('/admin/products/new')) return t('admin.productForm');
    if (pathname.includes('/admin/products/') && pathname.endsWith('/edit')) {
      return t('admin.productForm');
    }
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
      <AdminSidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center justify-between gap-4 border-b border-lumex-mist bg-white px-6">
          <h2 className="font-heading text-lg font-semibold text-lumex-graphite truncate">
            {getPageTitle(location.pathname)}
          </h2>

          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden sm:flex items-center gap-2 text-small">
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
              <span>{t('auth.logout')}</span>
            </Button>
          </div>
        </header>
        <main className="flex-1 p-6">
          <PageTransition key={location.pathname}>
            <Outlet />
          </PageTransition>
        </main>
      </div>
    </div>
  );
}
