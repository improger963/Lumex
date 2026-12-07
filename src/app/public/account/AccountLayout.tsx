import { Suspense } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { Bell, Heart, KeyRound, LogOut, MapPin, ShoppingBag, User } from 'lucide-react';
import { toast } from 'sonner';
import { Breadcrumbs } from '../../../components/common/Breadcrumbs';
import { PageLoader } from '../../../components/common/PageLoader';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { useLogout } from '../../../hooks/useAuth';
import {
  LUMEX_EASE,
  MOTION_DURATION,
  useLumexReducedMotion,
} from '../../../lib/motion';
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
      <header className="flex flex-col gap-4 rounded-card border border-border-subtle bg-surface-muted/60 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="min-w-0 space-y-2">
          <p className="text-overline uppercase text-emerald-800">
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
                'inline-flex min-h-12 min-w-0 items-center gap-2 rounded-control border border-border-subtle px-3 py-2 text-small transition-colors duration-150',
                active
                  ? 'bg-emerald-50 font-semibold text-emerald-800 ring-1 ring-emerald-200'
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
        <aside className="hidden rounded-card border border-border-subtle bg-surface p-3 shadow-1 lg:sticky lg:top-24 lg:block">
          {/* Who the settings belong to — identity first, then navigation. */}
          <div className="mb-3 flex items-center gap-3 rounded-control bg-surface-muted/70 p-3">
            <span
              aria-hidden="true"
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-small font-bold text-white tabular-nums"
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
                    'relative flex min-h-12 items-center gap-3 rounded-control px-3 py-3 text-small font-medium transition-colors duration-150',
                    active
                      ? 'bg-emerald-50 font-semibold text-emerald-800'
                      : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId={
                        prefersReduced ? undefined : 'account-sidebar-active'
                      }
                      transition={
                        prefersReduced
                          ? { duration: 0 }
                          : { duration: MOTION_DURATION.micro, ease: LUMEX_EASE }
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
              className="flex w-full items-center gap-3 rounded-control px-3 py-3 text-left text-small font-medium text-ink-muted transition-colors hover:bg-status-danger/10 hover:text-status-danger disabled:opacity-50"
            >
              <LogOut className="size-5 shrink-0" aria-hidden="true" strokeWidth={1.75} />
              <span>{t('account.sidebar.logout')}</span>
            </button>
          </nav>
        </aside>

        <div className="min-w-0 flex-1">
          <Suspense fallback={<PageLoader />}>
            <Outlet />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
