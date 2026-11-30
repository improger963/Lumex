import { Link, NavLink, useLocation } from 'react-router-dom';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import {
  Award,
  FolderTree,
  LayoutDashboard,
  Package,
  Settings,
  ShoppingBag,
  Store,
  Ticket,
  Users,
} from 'lucide-react';
import { LUMEX_EASE, MOTION_DURATION, useLumexReducedMotion } from '../../lib/motion';
import { cn } from '../../lib/utils';
import { useAuthStore } from '../../store/authStore';
import { Sheet, SheetContent } from '../ui/sheet';
import { Logo } from './Logo';

type AdminSidebarProps = {
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
};

export function AdminSidebar({
  mobileOpen,
  onMobileOpenChange,
}: AdminSidebarProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const role = useAuthStore((s) => s.role);
  const prefersReduced = useLumexReducedMotion();

  const navLinks = [
    {
      to: '/admin',
      label: t('admin.sidebar.dashboard'),
      icon: LayoutDashboard,
      end: true,
      adminOnly: false,
    },
    {
      to: '/admin/products',
      label: t('admin.sidebar.products'),
      icon: Package,
      end: false,
      adminOnly: false,
    },
    {
      to: '/admin/categories',
      label: t('admin.sidebar.categories'),
      icon: FolderTree,
      end: false,
      adminOnly: false,
    },
    {
      to: '/admin/brands',
      label: t('admin.sidebar.brands'),
      icon: Award,
      end: false,
      adminOnly: false,
    },
    {
      to: '/admin/orders',
      label: t('admin.sidebar.orders'),
      icon: ShoppingBag,
      end: false,
      adminOnly: false,
    },
    {
      to: '/admin/coupons',
      label: t('admin.sidebar.coupons'),
      icon: Ticket,
      end: false,
      adminOnly: false,
    },
    {
      to: '/admin/users',
      label: t('admin.sidebar.users'),
      icon: Users,
      end: false,
      adminOnly: true,
    },
    {
      to: '/admin/settings',
      label: t('admin.sidebar.settings'),
      icon: Settings,
      end: false,
      adminOnly: true,
    },
  ];

  const visibleLinks = navLinks.filter(
    (item) => !item.adminOnly || role === 'admin',
  );

  const isItemActive = (to: string, end: boolean) =>
    end ? location.pathname === to : location.pathname.startsWith(to);

  const renderSidebarContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col bg-white">
      <div className="flex h-16 items-center justify-between border-b border-lumex-mist px-5">
        <Link
          to="/admin"
          onClick={() => {
            if (isMobile) onMobileOpenChange(false);
          }}
        >
          <Logo size="sm" />
        </Link>
        <span className="text-caption font-medium text-lumex-stone">
          {t('admin.panelTitle')}
        </span>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto p-3">
        {visibleLinks.map((item) => {
          const Icon = item.icon;
          const active = isItemActive(item.to, item.end);
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => {
                if (isMobile) onMobileOpenChange(false);
              }}
              className={cn(
                'relative flex items-center gap-3 rounded-md px-3 py-2.5 text-small font-medium transition-colors whitespace-nowrap',
                active
                  ? 'bg-lumex-amber-soft text-lumex-graphite'
                  : 'text-lumex-stone hover:bg-lumex-sand hover:text-lumex-graphite',
              )}
            >
              {active && !isMobile && (
                <motion.span
                  layoutId="admin-sidebar-active"
                  transition={
                    prefersReduced
                      ? { duration: 0 }
                      : { duration: MOTION_DURATION.micro, ease: LUMEX_EASE }
                  }
                  className="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-r-pill bg-lumex-amber"
                />
              )}
              {active && isMobile && (
                <span className="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-r-pill bg-lumex-amber" />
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
      </nav>

      <div className="border-t border-lumex-mist p-3">
        <Link
          to="/"
          onClick={() => {
            if (isMobile) onMobileOpenChange(false);
          }}
          className="flex items-center gap-2.5 rounded-md px-3 py-2 text-small font-medium text-lumex-stone transition-colors hover:bg-lumex-sand hover:text-lumex-graphite"
        >
          <Store className="size-4 shrink-0" />
          <span>{t('admin.backToStore')}</span>
        </Link>
      </div>
    </div>
  );

  return (
    <>
      <aside
        data-admin-chrome
        className="hidden w-60 shrink-0 flex-col border-r border-lumex-mist bg-white lg:flex"
      >
        {renderSidebarContent(false)}
      </aside>

      <Sheet open={mobileOpen} onOpenChange={onMobileOpenChange}>
        <SheetContent side="left" className="w-64 p-0 sm:max-w-64" showCloseButton={false}>
          {renderSidebarContent(true)}
        </SheetContent>
      </Sheet>
    </>
  );
}
