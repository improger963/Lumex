import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import {
  Award,
  Boxes,
  DatabaseBackup,
  FolderTree,
  History,
  Inbox,
  LayoutDashboard,
  LogOut,
  Package,
  Percent,
  Settings,
  ShoppingBag,
  Store,
  Tags,
  Ticket,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useAdminStats } from '../../features/admin';
import { useLogout } from '../../hooks/useAuth';
import { LUMEX_EASE, MOTION_DURATION, useLumexReducedMotion } from '../../lib/motion';
import { cn } from '../../lib/utils';
import { useAuthStore } from '../../store/authStore';
import { Button } from '../ui/button';
import { Sheet, SheetContent } from '../ui/sheet';
import { Logo } from './Logo';

type AdminSidebarProps = {
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
};

type NavGroup = {
  id: string;
  labelKey: string;
  adminOnly?: boolean;
  items: {
    to: string;
    labelKey: string;
    icon: LucideIcon;
    end: boolean;
    adminOnly?: boolean;
    badgeKey?: 'moderation';
  }[];
};

const NAV_GROUPS: NavGroup[] = [
  {
    id: 'dashboard',
    labelKey: 'admin.sidebar.groups.dashboard',
    items: [
      {
        to: '/admin',
        labelKey: 'admin.sidebar.dashboard',
        icon: LayoutDashboard,
        end: true,
      },
    ],
  },
  {
    id: 'catalog',
    labelKey: 'admin.sidebar.groups.catalog',
    items: [
      {
        to: '/admin/products',
        labelKey: 'admin.sidebar.products',
        icon: Package,
        end: false,
      },
      {
        to: '/admin/categories',
        labelKey: 'admin.sidebar.categories',
        icon: FolderTree,
        end: false,
      },
      {
        to: '/admin/brands',
        labelKey: 'admin.sidebar.brands',
        icon: Award,
        end: false,
      },
      {
        to: '/admin/inventory',
        labelKey: 'adminExtra.navInventory',
        icon: Boxes,
        end: false,
      },
    ],
  },
  {
    id: 'orders',
    labelKey: 'admin.sidebar.groups.orders',
    items: [
      {
        to: '/admin/orders',
        labelKey: 'admin.sidebar.orders',
        icon: ShoppingBag,
        end: false,
      },
      {
        to: '/admin/moderation',
        labelKey: 'adminExtra.navModeration',
        icon: Inbox,
        end: false,
        badgeKey: 'moderation',
      },
    ],
  },
  {
    id: 'marketing',
    labelKey: 'admin.sidebar.groups.marketing',
    items: [
      {
        to: '/admin/discounts',
        labelKey: 'admin.sidebar.discounts',
        icon: Percent,
        end: false,
      },
      {
        to: '/admin/promo-rules',
        labelKey: 'adminExtra.navPromoRules',
        icon: Tags,
        end: false,
      },
      {
        to: '/admin/coupons',
        labelKey: 'admin.sidebar.coupons',
        icon: Ticket,
        end: false,
      },
    ],
  },
  {
    id: 'system',
    labelKey: 'admin.sidebar.groups.system',
    adminOnly: true,
    items: [
      {
        to: '/admin/users',
        labelKey: 'admin.sidebar.users',
        icon: Users,
        end: false,
        adminOnly: true,
      },
      {
        to: '/admin/settings',
        labelKey: 'admin.sidebar.settings',
        icon: Settings,
        end: false,
        adminOnly: true,
      },
      {
        to: '/admin/audit',
        labelKey: 'adminExtra.navAudit',
        icon: History,
        end: false,
        adminOnly: true,
      },
      {
        to: '/admin/backup',
        labelKey: 'adminExtra.navBackup',
        icon: DatabaseBackup,
        end: false,
        adminOnly: true,
      },
    ],
  },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'L';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function AdminSidebar({
  mobileOpen,
  onMobileOpenChange,
}: AdminSidebarProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const role = useAuthStore((s) => s.role);
  const logoutMutation = useLogout();
  const statsQuery = useAdminStats();
  const prefersReduced = useLumexReducedMotion();

  const pendingModerationCount =
    (statsQuery.data?.pendingReviews ?? 0) +
    (statsQuery.data?.pendingCallbacks ?? 0);

  const visibleGroups = NAV_GROUPS.filter(
    (group) => !group.adminOnly || role === 'admin',
  );

  const isItemActive = (to: string, end: boolean) =>
    end ? location.pathname === to : location.pathname.startsWith(to);

  const roleLabel =
    role === 'admin' ? t('admin.roleAdmin') : t('admin.roleManager');

  const handleLogout = async () => {
    await logoutMutation.mutateAsync();
    onMobileOpenChange(false);
    navigate('/admin/login', { replace: true });
  };

  const renderSidebarContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col bg-obsidian-900 text-alabaster-50">
      <div className="flex flex-col gap-1.5 border-b border-obsidian-700 px-5 py-4">
        <div className="flex items-center justify-between gap-2">
          <Link
            to="/admin"
            onClick={() => {
              if (isMobile) onMobileOpenChange(false);
            }}
            className="rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <Logo size="sm" variant="light" />
          </Link>
          <span className="inline-flex h-5 items-center rounded-xs border border-obsidian-700 bg-obsidian-800 px-2 font-mono text-[10px] font-semibold tracking-[0.08em] uppercase text-emerald-500">
            {roleLabel}
          </span>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto overscroll-contain px-3 py-4" aria-label={t('admin.panelTitle')}>
        {visibleGroups.map((group, groupIdx) => {
          const items = group.items.filter(
            (item) => !item.adminOnly || role === 'admin',
          );
          if (items.length === 0) return null;

          return (
            <div
              key={group.id}
              className={cn(
                groupIdx > 0 && 'mt-4 border-t border-obsidian-700 pt-4',
              )}
            >
              <p className="mb-1.5 px-3 text-[10px] font-semibold tracking-[0.16em] uppercase text-ink-subtle">
                {t(group.labelKey)}
              </p>
              <div className="space-y-0.5">
                {items.map((item) => {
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
                        'relative flex items-center gap-3 rounded-md px-3 py-2 text-small font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500',
                        active
                          ? 'bg-obsidian-800 font-semibold text-alabaster-50'
                          : 'text-ink-subtle hover:bg-obsidian-800/60 hover:text-alabaster-50',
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
                          className="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-r-xs bg-emerald-500"
                        />
                      )}
                      {active && isMobile && (
                        <span className="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-r-xs bg-emerald-500" />
                      )}
                      <Icon
                        className={cn(
                          'size-[17px] shrink-0',
                          active ? 'text-emerald-500' : 'text-ink-subtle',
                        )}
                        aria-hidden="true"
                      />
                      <span className="flex-1 truncate">{t(item.labelKey)}</span>
                      {item.badgeKey === 'moderation' && pendingModerationCount > 0 && (
                        <span className="ml-auto inline-flex min-w-5 items-center justify-center rounded-xs bg-emerald-600 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-alabaster-50">
                          {pendingModerationCount}
                        </span>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="space-y-2 border-t border-obsidian-700 p-3">
        <Link
          to="/"
          onClick={() => {
            if (isMobile) onMobileOpenChange(false);
          }}
          className="flex items-center gap-2.5 rounded-md px-3 py-2 text-small font-medium text-ink-subtle transition-colors hover:bg-obsidian-800/60 hover:text-alabaster-50"
        >
          <Store className="size-[17px] shrink-0" aria-hidden="true" />
          <span>{t('admin.backToStore')}</span>
        </Link>

        {user && (
          <div className="flex items-center justify-between gap-2 rounded-md border border-obsidian-700 bg-obsidian-800 p-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-emerald-600/20 font-mono text-caption font-semibold text-emerald-500">
                {getInitials(user.name)}
              </div>
              <div className="min-w-0">
                <p className="truncate text-caption font-semibold text-alabaster-50">
                  {user.name}
                </p>
                <p className="truncate text-[11px] text-ink-subtle">{roleLabel}</p>
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={() => void handleLogout()}
              disabled={logoutMutation.isPending}
              aria-label={t('auth.logout')}
              title={t('auth.logout')}
              className="shrink-0 text-ink-subtle hover:bg-obsidian-700 hover:text-alabaster-50"
            >
              <LogOut className="size-4" />
            </Button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside
        data-admin-chrome
        className="hidden w-[260px] shrink-0 flex-col border-r border-obsidian-700 bg-obsidian-900 lg:sticky lg:top-0 lg:flex lg:h-screen"
      >
        {renderSidebarContent(false)}
      </aside>

      <Sheet open={mobileOpen} onOpenChange={onMobileOpenChange}>
        <SheetContent
          side="left"
          className="w-[270px] border-r border-obsidian-700 bg-obsidian-900 p-0 sm:max-w-[270px]"
          showCloseButton={false}
        >
          {renderSidebarContent(true)}
        </SheetContent>
      </Sheet>
    </>
  );
}
