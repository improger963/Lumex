import { Suspense } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bell, Heart, KeyRound, LogOut, MapPin, MonitorSmartphone, ShoppingBag, User } from 'lucide-react';
import { toast } from 'sonner';
import { Breadcrumbs } from '../../../components/common/Breadcrumbs';
import { SelectionIndicator } from '../../../components/common/MotionPrimitives';
import { PageLoader } from '../../../components/common/PageLoader';
import { PageTransition } from '../../../components/common/PageTransition';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { useLogout } from '../../../hooks/useAuth';
import { useLumexReducedMotion } from '../../../lib/motion';
import { cn } from '../../../lib/utils';
import { useAuthStore } from '../../../store/authStore';

export function AccountLayout() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const role = useAuthStore((s) => s.role);
  const logoutMutation = useLogout();
  const prefersReduced = useLumexReducedMotion();

  if (!user) return null;

  const navItems = [
    {
      to: '/account',
      label: t('customerSpace.overviewProfile'),
      icon: User,
      end: true,
    },
    {
      to: '/account/orders',
      label: t('account.sidebar.orders'),
      icon: ShoppingBag,
      end: false,
    },
    {
      to: '/account/addresses',
      label: t('account.sidebar.addresses'),
      icon: MapPin,
      end: false,
    },
    {
      to: '/wishlist',
      label: t('wishlist.title'),
      icon: Heart,
      end: false,
    },
    {
      to: '/account/notifications',
      label: t('account.sidebar.notifications'),
      icon: Bell,
      end: false,
    },
    {
      to: '/account/password',
      label: t('account.sidebar.password'),
      icon: KeyRound,
      end: false,
    },
    {
      to: '/account/sessions',
      label: t('account.sidebar.sessions'),
      icon: MonitorSmartphone,
      end: false,
    },
  ];

  const isItemActive = (to: string, end: boolean) =>
    end ? location.pathname === to : location.pathname.startsWith(to);

  const handleLogout = async () => {
    if (logoutMutation.isPending) return;
    try {
      await logoutMutation.mutateAsync();
      toast.success(t('auth.logoutSuccess'));
      navigate('/', { replace: true });
    } catch {
      toast.error(t('common.errorDescription'));
    }
  };

  const roleLabel =
    role === 'admin' ? t('admin.roleAdmin') : t('admin.roleManager');

  const initials = user.name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase() || 'L';

  return (
    <div className="lumex-customer-surface space-y-6">
      <Breadcrumbs
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: t('pages.accountTitle') },
        ]}
      />

      {/* Account Header */}
      <header className="flex flex-col gap-4 border-b border-border-default pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-2">
          <p className="text-caption font-semibold text-brand-800">
            {t('account.eyebrow')}
          </p>
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <p className="min-w-0 break-words font-heading text-section font-bold text-ink">
              {t('account.greeting', { name: user.name })}
            </p>
            {role !== 'customer' && (
              <Badge variant="default">{roleLabel}</Badge>
            )}
          </div>
          <p className="break-all text-small text-ink-muted">{user.email}</p>
        </div>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => void handleLogout()}
          disabled={logoutMutation.isPending}
          className="self-start sm:self-auto lg:hidden"
        >
          <LogOut className="size-4" aria-hidden="true" strokeWidth={1.75} />
          <span>{t('account.sidebar.logout')}</span>
        </Button>
      </header>

      {/* Mobile horizontal navigation tabs */}
      <nav
        aria-label={t('pages.accountTitle')}
        className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:hidden"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = isItemActive(item.to, item.end);
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'relative inline-flex min-h-12 min-w-0 items-center gap-2 rounded-control border border-border-subtle px-3 py-2 text-small transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100',
                active
                  ? 'border-brand-800 bg-surface-sage font-semibold text-brand-800'
                  : 'font-medium text-ink-muted hover:bg-surface-muted hover:text-ink',
              )}
            >
              <Icon
                className={cn(
                  'size-5 shrink-0',
                  active ? 'text-emerald-800' : 'text-ink-muted',
                )}
                aria-hidden="true"
                strokeWidth={1.75}
              />
              <span className="min-w-0 break-words">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-[248px_minmax(0,1fr)] lg:items-start xl:gap-8">
        {/* Desktop sidebar */}
        <aside className="hidden border-r border-border-default pr-4 lg:sticky lg:top-[calc(var(--lumex-header-offset,96px)+0.5rem)] lg:block">
          {/* Who the settings belong to — identity first, then navigation. */}
          <div className="mb-3 flex items-center gap-3 py-3">
            <span
              aria-hidden="true"
              className="flex size-10 shrink-0 items-center justify-center rounded-small bg-brand-800 text-small font-bold text-white tabular-nums"
            >
              {initials}
            </span>
            <div className="min-w-0">
              <p className="truncate text-small font-semibold text-ink">
                {user.name}
              </p>
              <p className="truncate text-caption text-ink-muted">
                {user.email}
              </p>
            </div>
          </div>
          <div className="mb-2 border-t border-border-subtle" />
          <nav aria-label={t('pages.accountTitle')} className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = isItemActive(item.to, item.end);
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative flex min-h-12 items-center gap-3 rounded-control px-3 py-3 text-small font-medium transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) active:scale-[0.99] motion-reduce:transition-none motion-reduce:active:scale-100',
                    active
                      ? 'bg-surface-sage font-semibold text-brand-800'
                      : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
                  )}
                >
                  {active && (
                    <SelectionIndicator
                      layoutId={
                        prefersReduced
                          ? 'account-sidebar-static'
                          : 'account-sidebar-active'
                      }
                      className="absolute top-2 bottom-2 left-0 w-[3px] rounded-full bg-emerald-600"
                    />
                  )}
                  <Icon
                    className={cn(
                      'size-5 shrink-0',
                      active ? 'text-emerald-800' : 'text-ink-muted',
                    )}
                    aria-hidden="true"
                    strokeWidth={1.75}
                  />
                  <span className="min-w-0 break-words">{item.label}</span>
                </NavLink>
              );
            })}

            <div className="my-2 border-t border-border-subtle" />

            <button
              type="button"
              onClick={() => void handleLogout()}
              disabled={logoutMutation.isPending}
              className="flex w-full items-center gap-3 rounded-control px-3 py-3 text-left text-small font-medium text-ink-muted transition-colors duration-(--motion-button) hover:bg-status-danger/10 hover:text-status-danger motion-reduce:transition-none disabled:opacity-50"
            >
              <LogOut className="size-5 shrink-0" aria-hidden="true" strokeWidth={1.75} />
              <span>{t('account.sidebar.logout')}</span>
            </button>
          </nav>
        </aside>

        <div className="min-w-0 flex-1">
          <Suspense fallback={<PageLoader />}>
            <PageTransition key={location.pathname} mode="subtle">
              <Outlet />
            </PageTransition>
          </Suspense>
        </div>
      </div>
    </div>
  );
}
