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
    role === 'admin' ? t('admin.roleAdmin') : t('admin.roleManager');

  return (
    <div className="space-y-8">
      <Breadcrumbs
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: t('pages.accountTitle') },
        ]}
      />

      {/* Editorial Account Header */}
      <header className="flex flex-col gap-4 border-b border-lumex-mist pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <p className="text-eyebrow uppercase text-lumex-mint-deep">
            {t('account.eyebrow')}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <p className="truncate font-serif text-3xl font-semibold text-lumex-graphite sm:text-h1">
              {t('account.greeting', { name: user.name })}
            </p>
            {role !== 'customer' && (
              <Badge variant="default">{roleLabel}</Badge>
            )}
          </div>
          <p className="truncate text-lead text-lumex-stone">{user.email}</p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void handleLogout()}
          disabled={logoutMutation.isPending}
          className="self-start sm:self-auto lg:hidden"
        >
          <LogOut className="size-4" aria-hidden="true" />
          <span>{t('account.sidebar.logout')}</span>
        </Button>
      </header>

      {/* Mobile horizontal underline tabs */}
      <nav
        aria-label={t('pages.accountTitle')}
        className="-mt-4 flex items-center gap-1 overflow-x-auto border-b border-lumex-mist lg:hidden"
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
                '-mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-small whitespace-nowrap transition-colors',
                active
                  ? 'border-lumex-mint font-semibold text-lumex-graphite'
                  : 'border-transparent font-medium text-lumex-stone hover:text-lumex-graphite',
              )}
            >
              <Icon
                className={cn(
                  'size-4 shrink-0',
                  active ? 'text-lumex-mint-deep' : 'text-lumex-stone',
                )}
                aria-hidden="true"
              />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="flex flex-col gap-8 lg:flex-row lg:items-start">
        {/* Desktop sidebar */}
        <aside className="hidden w-[260px] shrink-0 rounded-xl border border-lumex-mist/85 bg-white p-3 lumex-specular lg:sticky lg:top-24 lg:block">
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
                    'relative flex items-center gap-3 rounded-md px-3.5 py-2.5 text-small font-medium whitespace-nowrap transition-colors',
                    active
                      ? 'bg-lumex-mint-soft text-lumex-graphite font-semibold'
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
                      className="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-r-pill bg-lumex-mint"
                    />
                  )}
                  <Icon
                    className={cn(
                      'size-[18px] shrink-0',
                      active ? 'text-lumex-mint-deep' : 'text-lumex-stone',
                    )}
                    aria-hidden="true"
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
              className="flex w-full items-center gap-3 rounded-md px-3.5 py-2.5 text-left text-small font-medium text-lumex-stone transition-colors hover:bg-lumex-error/10 hover:text-lumex-error disabled:opacity-50"
            >
              <LogOut className="size-[18px] shrink-0" aria-hidden="true" />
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
