import { Suspense } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { KeyRound, LogOut, MapPin, ShoppingBag, User } from 'lucide-react';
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
      label: t('account.sidebar.profile'),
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
      to: '/account/password',
      label: t('account.sidebar.password'),
      icon: KeyRound,
      end: false,
    },
  ];

  const isItemActive = (to: string, end: boolean) =>
    end ? location.pathname === to : location.pathname.startsWith(to);

  const handleLogout = async () => {
    await logoutMutation.mutateAsync();
    toast.success(t('auth.logoutSuccess'));
    navigate('/', { replace: true });
  };

  const roleLabel =
    role === 'admin'
      ? t('admin.roleAdmin')
      : role === 'manager'
        ? t('admin.roleManager')
        : t('admin.roleCustomer');

  const roleBadgeVariant =
    role === 'admin' || role === 'manager' ? 'status' : 'secondary';

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: t('pages.accountTitle') },
        ]}
      />

      <div className="flex flex-col gap-4 rounded-lg border border-lumex-mist bg-white p-5 shadow-soft sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <p className="font-heading text-xl font-bold text-lumex-graphite truncate">
              {t('account.greeting', { name: user.name })}
            </p>
            <Badge variant={roleBadgeVariant}>{roleLabel}</Badge>
          </div>
          <p className="text-small text-lumex-stone truncate">{user.email}</p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void handleLogout()}
          disabled={logoutMutation.isPending}
          className="self-start sm:self-auto md:hidden"
        >
          <LogOut className="size-4" />
          <span>{t('account.sidebar.logout')}</span>
        </Button>
      </div>

      {/* Mobile horizontal scrollable tabs */}
      <nav
        aria-label={t('pages.accountTitle')}
        className="flex items-center gap-2 overflow-x-auto pb-1 md:hidden"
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
                'inline-flex shrink-0 items-center gap-2 rounded-md border px-3.5 py-2 text-small font-medium whitespace-nowrap transition-colors',
                active
                  ? 'border-lumex-amber bg-lumex-amber-soft text-lumex-graphite'
                  : 'border-lumex-mist bg-white text-lumex-stone hover:bg-lumex-sand hover:text-lumex-graphite',
              )}
            >
              <Icon
                className={cn(
                  'size-4 shrink-0',
                  active ? 'text-lumex-graphite' : 'text-lumex-stone',
                )}
              />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        {/* Desktop sidebar */}
        <aside className="hidden w-60 shrink-0 rounded-lg border border-lumex-mist bg-white p-3 shadow-soft md:block">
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
                    'relative flex items-center gap-3 rounded-md px-3 py-2.5 text-small font-medium transition-colors whitespace-nowrap',
                    active
                      ? 'bg-lumex-amber-soft text-lumex-graphite'
                      : 'text-lumex-stone hover:bg-lumex-sand hover:text-lumex-graphite',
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
                      className="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-r-pill bg-lumex-amber"
                    />
                  )}
                  <Icon
                    className={cn(
                      'size-4 shrink-0',
                      active ? 'text-lumex-graphite' : 'text-lumex-stone',
                    )}
                  />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}

            <div className="my-2 border-t border-lumex-mist" />

            <button
              type="button"
              onClick={() => void handleLogout()}
              disabled={logoutMutation.isPending}
              className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-small font-medium text-lumex-error transition-colors hover:bg-lumex-error/10 disabled:opacity-50"
            >
              <LogOut className="size-4 shrink-0" />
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
