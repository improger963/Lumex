import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import {
  Award,
  ArrowLeftRight,
  BarChart3,
  Boxes,
  ClipboardList,
  ChevronDown,
  CreditCard,
  X,
  DatabaseBackup,
  FolderTree,
  History,
  Inbox,
  Images,
  Landmark,
  LayoutDashboard,
  LayoutTemplate,
  ListChecks,
  LogOut,
  Mail,
  MessagesSquare,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Percent,
  ReceiptText,
  RotateCcw,
  Settings,
  ShoppingBag,
  Store,
  Warehouse,
  Tags,
  Ticket,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useActionCenter, useAdminStats } from '../../features/admin';
import { useLogout } from '../../hooks/useAuth';
import { LUMEX_EASE, MOTION_DURATION, useLumexReducedMotion } from '../../lib/motion';
import { can, type Capability } from '../../lib/permissions';
import { cn } from '../../lib/utils';
import { useAuthStore } from '../../store/authStore';
import { CollapseRegion } from '../common/MotionPrimitives';
import { Button } from '../ui/button';
import { Sheet, SheetContent, SheetTitle } from '../ui/sheet';
import { toast } from 'sonner';
import { Logo } from './Logo';

type AdminSidebarProps = {
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
};

type NavItem = {
  to: string;
  labelKey: string;
  icon: LucideIcon;
  end: boolean;
  adminOnly?: boolean;
  /** Capability that gates the item (see lib/permissions). */
  capability?: Capability;
  badgeKey?: 'moderation' | 'chats' | 'outbox' | 'attention';
  /** Secondary deep links, rendered indented under the item. */
  children?: { to: string; labelKey: string }[];
};

type NavGroup = {
  id: string;
  labelKey: string;
  adminOnly?: boolean;
  items: NavItem[];
};

/** Deep links into the orders list, kept in the sidebar as a compact sub-list. */
const ORDER_STATUS_VIEWS = (['new', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled', 'returned'] as const).map((status) => ({
  to: `/admin/orders?status=${status}`,
  labelKey: `order.status.${status}`,
}));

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
      {
        to: '/admin/action-center',
        labelKey: 'admin.sidebar.actionCenter',
        icon: ListChecks,
        end: true,
        badgeKey: 'attention',
      },
    ],
  },
  {
    id: 'orders',
    labelKey: 'admin.sidebar.groups.orders',
    items: [
      {
        to: '/admin/orders',
        labelKey: 'admin.common.all',
        icon: ShoppingBag,
        end: false,
        capability: 'orders',
        children: ORDER_STATUS_VIEWS,
      },
      { to: '/admin/returns', labelKey: 'retail.returns', icon: RotateCcw, end: false, capability: 'returns' },
      // V8.3.4 §01 — money operations consoles (backend transport only). The
      // server grants `payments` to managers; refund execution is a narrower
      // `returns.refund` act handled inside the screen.
      { to: '/admin/payments', labelKey: 'adminV84.nav.payments', icon: CreditCard, end: false, capability: 'payments' },
      { to: '/admin/refunds', labelKey: 'adminV84.nav.refunds', icon: ReceiptText, end: false, capability: 'returns' },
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
    ],
  },
  {
    id: 'supply',
    labelKey: 'admin.sidebar.groups.supply',
    items: [
      {
        to: '/admin/inventory',
        labelKey: 'adminExtra.navInventory',
        icon: Boxes,
        end: false,
      },
      { to: '/admin/warehouses', labelKey: 'retail.warehouses', icon: Warehouse, end: false, capability: 'inventory' },
      { to: '/admin/transfers', labelKey: 'retail.transfers', icon: ArrowLeftRight, end: false, capability: 'inventory' },
      { to: '/admin/counts', labelKey: 'retail.counts', icon: ClipboardList, end: false, capability: 'inventory' },
      { to: '/admin/suppliers', labelKey: 'retail.suppliers', icon: Store, end: false, capability: 'suppliers' },
      { to: '/admin/purchases', labelKey: 'retail.purchases', icon: ShoppingBag, end: false, capability: 'purchases' },
    ],
  },
  {
    id: 'customers',
    labelKey: 'adminV7.customers',
    items: [
      { to: '/admin/customers', labelKey: 'crm.title', icon: Users, end: false, capability: 'customers' },
      {
        to: '/admin/crm/followups',
        labelKey: 'adminV83.nav.followups',
        icon: ListChecks,
        end: false,
        capability: 'customers',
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
        to: '/admin/promotions',
        labelKey: 'admin.sidebar.promotions',
        icon: Percent,
        end: false,
      },
      {
        to: '/admin/coupons',
        labelKey: 'admin.sidebar.coupons',
        icon: Ticket,
        end: false,
      },
      { to: '/admin/content/daily-offer', labelKey: 'adminV7.dailyOffer', icon: Tags, end: true, capability: 'content.merchandising' },
    ],
  },
  {
    id: 'content',
    labelKey: 'adminV7.website',
    items: [
      {
        to: '/admin/content',
        labelKey: 'admin.sidebar.cms',
        icon: LayoutTemplate,
        end: true,
      },
      { to: '/admin/content/slider', labelKey: 'adminV7.banners', icon: Images, end: true, capability: 'content.merchandising' },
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
    id: 'finance',
    labelKey: 'finance.title',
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
      // V8.3.3 §5 — treasury ledger and the §4 reporting surface (backend only).
      {
        to: '/admin/finance/treasury',
        labelKey: 'adminV83.nav.treasury',
        icon: Landmark,
        end: false,
        adminOnly: true,
        capability: 'finance',
      },
      {
        to: '/admin/finance/reports',
        labelKey: 'adminV83.nav.reports',
        icon: BarChart3,
        end: false,
        adminOnly: true,
        capability: 'finance',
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
  // Same rule list the dashboard and the Action Center are built from, so the
  // sidebar badge can never disagree with the page it opens. It counts open
  // areas rather than records: a backlog of hundreds is not a usable nav badge,
  // and the page states both numbers.
  const actionCenter = useActionCenter();
  const prefersReduced = useLumexReducedMotion();
  const [userCollapsedPref, setUserCollapsedPref] = useState<boolean | null>(() => {
    try {
      const saved = localStorage.getItem('lumex_admin_sidebar_collapsed');
      return saved === null ? null : saved === 'true';
    } catch { return null; }
  });
  const [closedGroups, setClosedGroups] = useState<Record<string, boolean>>({});
  const [closedViews, setClosedViews] = useState<Record<string, boolean>>({});

  // Re-open a nested view list whenever navigation lands on one of its links.
  useEffect(() => {
    setClosedViews({});
  }, [location.pathname, location.search]);

  const toggleSidebar = () => {
    const next = !collapsed;
    setUserCollapsedPref(next);
    try { localStorage.setItem('lumex_admin_sidebar_collapsed', String(next)); } catch {}
  };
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

  const getBadgeCount = (badgeKey?: 'moderation' | 'chats' | 'outbox' | 'attention'): number => {
    if (badgeKey === 'moderation') return pendingModerationCount;
    if (badgeKey === 'chats') return unreadChatsCount;
    if (badgeKey === 'outbox') return outboxAlertCount;
    if (badgeKey === 'attention') return actionCenter.summary.areas;
    return 0;
  };

  const visibleGroups = NAV_GROUPS.filter(
    (group) => !group.adminOnly || role === 'admin',
  );

  const isItemActive = (to: string, end: boolean, looseOrders = false) => {
    const [pathname, query] = to.split('?');
    if (pathname === '/admin/content') {
      return location.pathname === pathname || (
        location.pathname.startsWith(`${pathname}/`) &&
        !['daily-offer', 'slider', 'media'].some((section) => location.pathname === `${pathname}/${section}`)
      );
    }
    const matchesPath = end ? location.pathname === pathname :
      location.pathname === pathname || location.pathname.startsWith(`${pathname}/`);
    if (!matchesPath) return false;
    const current = new URLSearchParams(location.search);
    if (query) return [...new URLSearchParams(query)].every(([key, value]) => current.get(key) === value);
    if (pathname === '/admin/orders' && location.pathname === pathname && !looseOrders) return !current.has('status');
    return true;
  };

  const roleLabel =
    role === 'admin' ? t('admin.roleAdmin') : t('admin.roleManager');

  const handleLogout = async () => {
    if (logoutMutation.isPending) return;
    try {
      await logoutMutation.mutateAsync();
      onMobileOpenChange(false);
      navigate('/admin/login', { replace: true });
    } catch { toast.error(t('common.error')); }
  };

  const renderSidebarContent = (isMobile: boolean) => {
    const isCompact = !isMobile && collapsed;

    return (
      <div className="flex h-full min-h-0 flex-col bg-surface-dark text-ink-inverse">
        <div
          className={cn(
            'flex h-16 shrink-0 items-center border-b border-graphite-800 px-4',
            isCompact ? 'justify-center' : 'justify-between gap-2',
          )}
        >
          {!isCompact && (
            <Link
              to="/admin"
              onClick={() => {
                if (isMobile) onMobileOpenChange(false);
              }}
              className="flex min-w-0 shrink-0 items-center gap-2 rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
            >
              <Logo size="sm" variant="light" />
            </Link>
          )}
          <div className="flex shrink-0 items-center gap-2">
            {!isMobile && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={toggleSidebar}
                aria-label={t(isCompact ? 'adminWorkspace.expandNav' : 'adminWorkspace.collapseNav')}
                title={t(isCompact ? 'adminWorkspace.expandNav' : 'adminWorkspace.collapseNav')}
                aria-expanded={!isCompact}
                className="text-ink-inverse-secondary hover:bg-surface-dark-elevated hover:text-ink-inverse [@media(pointer:coarse)]:size-11"
              >
                {isCompact ? (
                  <PanelLeftOpen className="size-4" />
                ) : (
                  <PanelLeftClose className="size-4" />
                )}
              </Button>
            )}
            {isMobile && (
              <Button variant="ghost" size="icon" onClick={() => onMobileOpenChange(false)} aria-label={t('common.close')} className="text-ink-inverse-secondary hover:bg-surface-dark-elevated hover:text-ink-inverse">
                <X className="size-5" aria-hidden="true" />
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
            const groupActive = items.some(
              (item) =>
                isItemActive(item.to, item.end) ||
                (item.children ?? []).some((child) => isItemActive(child.to, true)),
            );
            const groupOpen = isCompact || !closedGroups[group.id] || groupActive;
            const showGroupLabel = !isCompact && items.length > 1;
            const groupId = `admin-nav-${isMobile ? 'mobile' : 'desktop'}-${group.id}`;

            return (
              <div
                key={group.id}
                className={cn(
                  groupIdx > 0 && 'mt-3 border-t border-graphite-800 pt-3'
                )}
              >
                {showGroupLabel && (
                    <button
                      type="button"
                      aria-expanded={groupOpen}
                      aria-controls={groupId}
                      onClick={() => setClosedGroups((current) => ({ ...current, [group.id]: !current[group.id] }))}
                      className="mb-1 flex min-h-9 w-full items-center justify-between gap-2 rounded-control px-3 text-left text-caption font-semibold text-ink-inverse-secondary transition-colors duration-(--motion-button) hover:bg-surface-dark-elevated motion-reduce:transition-none [@media(pointer:coarse)]:min-h-11"
                    >
                      <span>{t(group.labelKey)}</span>
                      <ChevronDown className={cn('size-4 shrink-0 transition-transform duration-(--motion-button) motion-reduce:transition-none', !groupOpen && '-rotate-90')} aria-hidden="true" />
                    </button>
                  )}
                <CollapseRegion id={groupId} open={groupOpen} keepMounted className="space-y-1">
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active = isItemActive(item.to, item.end, isCompact);
                    const label = t(item.labelKey);
                    const children = item.children ?? [];
                    const childActive = children.some((child) => isItemActive(child.to, true));
                    const viewsOpen = closedViews[item.to] ?? childActive;
                    const viewsId = `admin-nav-views-${isMobile ? 'mobile' : 'desktop'}-${group.id}-${item.to.replace(/\W+/g, '-')}`;

                    return (
                      <div key={item.to}>
                        <Link
                          to={item.to}
                          title={label}
                          aria-label={isCompact ? label : undefined}
                          aria-current={active ? 'page' : false}
                          onClick={() => {
                            if (isMobile) onMobileOpenChange(false);
                          }}
                          className={cn(
                            'relative flex min-h-11 items-center rounded-control py-2 text-small font-medium transition-[colors,transform] duration-(--motion-button) active:scale-[0.99] motion-reduce:transition-none motion-reduce:transform-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700',
                            isMobile && 'min-h-11 py-3',
                            isCompact ? 'justify-center px-2' : 'gap-3 px-3',
                            active
                              ? 'text-lime-400 font-semibold'
                              : 'text-ink-inverse-secondary hover:bg-surface-dark-elevated hover:text-ink-inverse',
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
                              className="absolute inset-0 rounded-control border-l-2 border-lime-400 bg-surface-dark-elevated"
                              aria-hidden="true"
                            />
                          )}
                          {active && isMobile && (
                            <span
                              className="absolute inset-0 rounded-control border-l-2 border-lime-400 bg-surface-dark-elevated"
                              aria-hidden="true"
                            />
                          )}
                          <Icon
                            className={cn(
                              'relative z-10 size-5 shrink-0',
                              active ? 'text-lime-400' : 'text-graphite-400',
                            )}
                            aria-hidden="true"
                          />
                          {!isCompact && (
                            <span className="relative z-10 min-w-0 flex-1 break-words">{label}</span>
                          )}
                          {!isCompact && getBadgeCount(item.badgeKey) > 0 && (
                            <AnimatePresence mode="popLayout" initial={false}>
                              <motion.span
                                key={getBadgeCount(item.badgeKey)}
                                initial={prefersReduced ? false : { scale: 0.85, opacity: 0.6 }}
                                animate={{ scale: 1, opacity: 1 }}
                                transition={{ duration: prefersReduced ? 0 : MOTION_DURATION.micro, ease: LUMEX_EASE }}
                                className="relative z-10 ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-lime-400 px-2 py-1 text-micro font-bold leading-none text-graphite-900 tabular-nums"
                              >
                                {getBadgeCount(item.badgeKey)}
                              </motion.span>
                            </AnimatePresence>
                          )}
                          {isCompact && getBadgeCount(item.badgeKey) > 0 && (
                            <span
                              className="absolute top-2 right-2 size-2 rounded-full bg-lime-400 ring-2 ring-surface-dark"
                              aria-hidden="true"
                            />
                          )}
                        </Link>
                        {children.length > 0 && !isCompact && (
                          <>
                            <button
                              type="button"
                              aria-expanded={viewsOpen}
                              aria-controls={viewsId}
                              onClick={() =>
                                setClosedViews((current) => ({
                                  ...current,
                                  [item.to]: !(current[item.to] ?? childActive),
                                }))
                              }
                              className="mt-0.5 flex min-h-9 w-full items-center justify-between gap-2 rounded-control px-3 text-left text-caption font-medium text-graphite-400 transition-colors duration-(--motion-button) hover:bg-surface-dark-elevated hover:text-ink-inverse motion-reduce:transition-none [@media(pointer:coarse)]:min-h-11"
                            >
                              <span>{t('admin.sidebar.byStatus')}</span>
                              <ChevronDown
                                className={cn(
                                  'size-3.5 shrink-0 transition-transform duration-(--motion-button) motion-reduce:transition-none',
                                  !viewsOpen && '-rotate-90',
                                )}
                                aria-hidden="true"
                              />
                            </button>
                            <CollapseRegion
                              id={viewsId}
                              open={viewsOpen}
                              keepMounted
                              className="mt-1 mb-1 ml-5 space-y-0.5 border-l border-graphite-800 pl-2"
                            >
                              {children.map((child) => {
                                const childIsActive = isItemActive(child.to, true);

                                return (
                                  <Link
                                    key={child.to}
                                    to={child.to}
                                    aria-current={childIsActive ? 'page' : false}
                                    onClick={() => {
                                      if (isMobile) onMobileOpenChange(false);
                                    }}
                                    className={cn(
                                      'flex min-h-9 items-center rounded-small px-2 py-1 text-caption transition-colors duration-(--motion-button) motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 [@media(pointer:coarse)]:min-h-11',
                                      childIsActive
                                        ? 'bg-surface-dark-elevated font-semibold text-lime-400'
                                        : 'text-graphite-400 hover:bg-surface-dark-elevated hover:text-ink-inverse',
                                    )}
                                  >
                                    {t(child.labelKey)}
                                  </Link>
                                );
                              })}
                            </CollapseRegion>
                          </>
                        )}
                      </div>
                    );
                  })}
                </CollapseRegion>
              </div>
            );
          })}
        </nav>

        <div
          className={cn(
            'space-y-2 border-t border-graphite-800 p-3',
            isMobile && 'safe-bottom-bar',
          )}
        >
          <Link
            to="/"
            title={t('admin.backToStore')}
            aria-label={isCompact ? t('admin.backToStore') : undefined}
            onClick={() => {
              if (isMobile) onMobileOpenChange(false);
            }}
            className={cn(
              'flex min-h-11 items-center rounded-control py-2 text-small font-medium text-ink-inverse-secondary transition-colors duration-(--motion-button) hover:bg-surface-dark-elevated hover:text-ink-inverse motion-reduce:transition-none',
              isMobile && 'min-h-11',
              isCompact ? 'justify-center px-2' : 'gap-3 px-3',
            )}
          >
            <Store className="size-5 shrink-0 text-graphite-400" aria-hidden="true" />
            {!isCompact && <span>{t('admin.backToStore')}</span>}
          </Link>

          {user && !isCompact && (
            <div className="flex items-center justify-between gap-2 border-t border-graphite-800 px-3 pt-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-small bg-lime-400 font-heading text-caption font-bold text-graphite-900">
                  {getInitials(user.name)}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-caption font-semibold text-ink-inverse">
                    {user.name}
                  </p>
                  <p className="truncate text-micro text-graphite-400">{roleLabel}</p>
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
                className="shrink-0 text-graphite-400 hover:bg-surface-dark-elevated hover:text-ink-inverse [@media(pointer:coarse)]:size-11"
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
                className="text-graphite-400 hover:bg-surface-dark-elevated hover:text-ink-inverse [@media(pointer:coarse)]:size-11"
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
          'hidden shrink-0 flex-col border-r border-graphite-800 bg-surface-dark transition-[width] duration-(--motion-hover) motion-reduce:transition-none lg:sticky lg:top-0 lg:flex lg:h-dvh',
          collapsed ? 'w-[72px]' : 'w-64',
        )}
      >
        {renderSidebarContent(false)}
      </aside>

      <Sheet open={mobileOpen} onOpenChange={onMobileOpenChange}>
        <SheetContent
          side="left"
          className="lumex-admin-surface border-r border-graphite-800 bg-surface-dark data-[side=left]:w-[min(90vw,320px)] data-[side=left]:sm:max-w-[320px]"
          showCloseButton={false}
        >
          <SheetTitle className="sr-only">{t('admin.panelTitle')}</SheetTitle>
          {renderSidebarContent(true)}
        </SheetContent>
      </Sheet>
    </>
  );
}
