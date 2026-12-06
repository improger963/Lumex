import { useEffect, useState } from 'react';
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
  Images,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Mail,
  MessagesSquare,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Percent,
  Settings,
  ShoppingBag,
  Store,
  Tags,
  Ticket,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useAdminStats } from '../../features/admin';
import { useLogout } from '../../hooks/useAuth';
import { LUMEX_EASE, MOTION_DURATION, useLumexReducedMotion } from '../../lib/motion';
import { can, type Capability } from '../../lib/permissions';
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
    /** Capability that gates the item (see lib/permissions). */
    capability?: Capability;
    badgeKey?: 'moderation' | 'chats' | 'outbox';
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
      {
        to: '/admin/chats',
        labelKey: 'admin.sidebar.chats',
        icon: MessagesSquare,
        end: false,
        badgeKey: 'chats',
      },
      {
        to: '/admin/outbox',
        labelKey: 'admin.sidebar.outbox',
        icon: Mail,
        end: false,
        badgeKey: 'outbox',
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
    id: 'content',
    labelKey: 'admin.sidebar.groups.content',
    items: [
      {
        to: '/admin/content',
        labelKey: 'admin.sidebar.cms',
        icon: LayoutTemplate,
        end: false,
      },
      {
        to: '/admin/content/media',
        labelKey: 'admin.sidebar.cmsMedia',
        icon: Images,
        end: true,
        capability: 'content.media',
      },
    ],
  },
  {
    id: 'system',
    labelKey: 'admin.sidebar.groups.system',
    adminOnly: true,
    items: [
      {
        to: '/admin/finance',
        labelKey: 'finance.title',
        icon: Wallet,
        end: false,
        adminOnly: true,
        capability: 'finance',
      },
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
  const [userCollapsedPref, setUserCollapsedPref] = useState<boolean | null>(null);
  const [isXlUp, setIsXlUp] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1280px)').matches : true,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1280px)');
    const onChange = (e: MediaQueryListEvent) => setIsXlUp(e.matches);
    setIsXlUp(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const collapsed = userCollapsedPref !== null ? userCollapsedPref : !isXlUp;

  const pendingModerationCount =
    (statsQuery.data?.pendingReviews ?? 0) +
    (statsQuery.data?.pendingCallbacks ?? 0);
  const unreadChatsCount = statsQuery.data?.unreadChats ?? 0;
  const outboxAlertCount =
    (statsQuery.data?.queuedOutbox ?? 0) + (statsQuery.data?.failedOutbox ?? 0);

  const getBadgeCount = (badgeKey?: 'moderation' | 'chats' | 'outbox'): number => {
    if (badgeKey === 'moderation') return pendingModerationCount;
    if (badgeKey === 'chats') return unreadChatsCount;
    if (badgeKey === 'outbox') return outboxAlertCount;
    return 0;
  };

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

  const renderSidebarContent = (isMobile: boolean) => {
    const isCompact = !isMobile && collapsed;

    return (
      <div className="flex h-full flex-col bg-surface text-ink">
        <div
          className={cn(
            'flex h-16 shrink-0 items-center border-b border-border-subtle px-4',
            isCompact ? 'justify-center' : 'justify-between gap-2',
          )}
        >
          {!isCompact && (
            <Link
              to="/admin"
              onClick={() => {
                if (isMobile) onMobileOpenChange(false);
              }}
              className="flex min-w-0 shrink-0 items-center gap-2 rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            >
              <Logo size="sm" variant="dark" />
            </Link>
          )}
          <div className="flex shrink-0 items-center gap-2">
            {!isMobile && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setUserCollapsedPref(!collapsed)}
                aria-label={isCompact ? t('admin.common.menu') : t('admin.common.close')}
                className="text-ink-muted hover:bg-surface-muted hover:text-ink [@media(pointer:coarse)]:size-11"
              >
                {isCompact ? (
                  <PanelLeftOpen className="size-4" />
                ) : (
                  <PanelLeftClose className="size-4" />
                )}
              </Button>
            )}
          </div>
        </div>

        <nav
          className="flex-1 overflow-y-auto overscroll-contain px-3 py-4"
          aria-label={t('admin.panelTitle')}
        >
          {visibleGroups.map((group, groupIdx) => {
            const items = group.items.filter((item) => {
              if (item.adminOnly && role !== 'admin') return false;
              if (item.capability && !can(role, item.capability)) return false;
              return true;
            });
            if (items.length === 0) return null;

            return (
              <div
                key={group.id}
                className={cn(
                  groupIdx > 0 && 'mt-4 border-t border-border-subtle pt-4',
                )}
              >
                {!isCompact && (
                  <p className="mb-2 px-3 text-micro font-semibold tracking-[0.08em] uppercase text-ink-muted">
                    {t(group.labelKey)}
                  </p>
                )}
                <div className="space-y-1">
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active = isItemActive(item.to, item.end);
                    const label = t(item.labelKey);

                    return (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        end={item.end}
                        title={isCompact ? label : undefined}
                        onClick={() => {
                          if (isMobile) onMobileOpenChange(false);
                        }}
                        className={cn(
                          'relative flex items-center rounded-control py-2 text-small font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600',
                          isMobile && 'min-h-11 py-3',
                          isCompact ? 'justify-center px-2' : 'gap-3 px-3',
                          active
                            ? 'text-emerald-800 font-semibold'
                            : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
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
                            className="absolute inset-0 rounded-control bg-emerald-50 border border-emerald-100"
                            aria-hidden="true"
                          />
                        )}
                        {active && isMobile && (
                          <span
                            className="absolute inset-0 rounded-control bg-emerald-50 border border-emerald-100"
                            aria-hidden="true"
                          />
                        )}
                        <Icon
                          className={cn(
                            'relative z-10 size-5 shrink-0',
                            active ? 'text-emerald-600' : 'text-ink-subtle',
                          )}
                          aria-hidden="true"
                        />
                        {!isCompact && (
                          <span className="relative z-10 flex-1 truncate">{label}</span>
                        )}
                        {!isCompact && getBadgeCount(item.badgeKey) > 0 && (
                          <span className="relative z-10 ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-emerald-700 px-2 py-1 text-micro font-bold leading-none text-white tabular-nums">
                            {getBadgeCount(item.badgeKey)}
                          </span>
                        )}
                        {isCompact && getBadgeCount(item.badgeKey) > 0 && (
                          <span
                            className="absolute top-2 right-2 size-2 rounded-full bg-emerald-600 ring-2 ring-surface"
                            aria-hidden="true"
                          />
                        )}
                      </NavLink>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div
          className={cn(
            'space-y-2 border-t border-border-subtle p-3',
            isMobile && 'safe-bottom-bar',
          )}
        >
          <Link
            to="/"
            title={isCompact ? t('admin.backToStore') : undefined}
            onClick={() => {
              if (isMobile) onMobileOpenChange(false);
            }}
            className={cn(
              'flex items-center rounded-control py-2 text-small font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink',
              isMobile && 'min-h-11',
              isCompact ? 'justify-center px-2' : 'gap-3 px-3',
            )}
          >
            <Store className="size-5 shrink-0 text-ink-subtle" aria-hidden="true" />
            {!isCompact && <span>{t('admin.backToStore')}</span>}
          </Link>

          {user && !isCompact && (
            <div className="flex items-center justify-between gap-2 rounded-control border border-border-subtle bg-surface-muted p-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 font-heading text-caption font-bold text-emerald-800">
                  {getInitials(user.name)}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-caption font-semibold text-ink">
                    {user.name}
                  </p>
                  <p className="truncate text-micro text-ink-muted">{roleLabel}</p>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => void handleLogout()}
                disabled={logoutMutation.isPending}
                aria-label={t('auth.logout')}
                title={t('auth.logout')}
                className="shrink-0 text-ink-muted hover:bg-surface hover:text-ink [@media(pointer:coarse)]:size-11"
              >
                <LogOut className="size-4" />
              </Button>
            </div>
          )}

          {user && isCompact && (
            <div className="flex justify-center">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => void handleLogout()}
                disabled={logoutMutation.isPending}
                aria-label={t('auth.logout')}
                title={t('auth.logout')}
                className="text-ink-muted hover:bg-surface-muted hover:text-ink [@media(pointer:coarse)]:size-11"
              >
                <LogOut className="size-4" />
              </Button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      <aside
        data-admin-chrome
        className={cn(
          'hidden shrink-0 flex-col border-r border-border-subtle bg-surface transition-[width] duration-200 lg:sticky lg:top-0 lg:flex lg:h-dvh',
          collapsed ? 'w-[76px]' : 'w-[268px]',
        )}
      >
        {renderSidebarContent(false)}
      </aside>

      <Sheet open={mobileOpen} onOpenChange={onMobileOpenChange}>
        <SheetContent
          side="left"
          className="w-[min(86vw,280px)] border-r border-border-subtle bg-surface p-0 sm:max-w-[280px]"
          showCloseButton={false}
        >
          {renderSidebarContent(true)}
        </SheetContent>
      </Sheet>
    </>
  );
}
