import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bell, HelpCircle, LogOut, Menu, Search, Store, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../../components/ui/dropdown-menu';
import {
  AdminBreadcrumb,
  type AdminBreadcrumbItem,
} from '../../components/admin/AdminBreadcrumb';
import { AdminErrorBoundary } from '../../components/admin/AdminErrorBoundary';
import { GlobalSearchModal } from '../../components/admin/GlobalSearchModal';
import { RequireCapability } from '../../components/admin/RequireCapability';
import { LanguageSwitch } from '../../components/common/LanguageSwitch';
import { PageLoader } from '../../components/common/PageLoader';
import { PageTransition } from '../../components/common/PageTransition';
import { AdminSidebar } from '../../components/layout/AdminSidebar';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { useActionCenter } from '../../features/admin';
import { useLogout } from '../../hooks/useAuth';
import { useCrossTabSync } from '../../hooks/useCommunication';
import { useScrollThreshold } from '../../hooks/useScrollThreshold';
import { subscribeSessionExpired } from '../../lib/queryKeys';
import { usePageSeo } from '../../lib/seo';
import { cn } from '../../lib/utils';
import {
  CHAT_CAPABILITIES,
  COMMERCE_CAPABILITIES,
  useRealtimeStatus,
  useTopic,
} from '../../services/realtime';
import { useAuthStore } from '../../store/authStore';

/** /admin/content/<segment> → i18n leaf under admin.cms.kinds. */
const CONTENT_TITLE_KEYS: Record<string, string> = {
  'site-info': 'siteInfo',
  navigation: 'navigation',
  home: 'home',
  slider: 'slider',
  'daily-offer': 'dailyOffer',
  banners: 'banners',
  announcement: 'announcement',
  benefits: 'benefits',
  cta: 'cta',
  faq: 'faq',
  seo: 'seo',
  legal: 'legal',
  pages: 'pages',
  media: 'media',
};

export function AdminLayout() {
  const user = useAuthStore((s) => s.user);
  const role = useAuthStore((s) => s.role);
  const sessionStatus = useAuthStore((s) => s.sessionStatus);
  const permissions = useAuthStore((s) => s.permissions);
  const location = useLocation();
  if (sessionStatus === 'pending') return <PageLoader />;
  if (sessionStatus !== 'authenticated' || !user || (role !== 'admin' && role !== 'manager')) {
    const nextTarget = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/admin/login?next=${nextTarget}`} replace />;
  }
  if (permissions === null) return <Navigate to="/403" replace />;
  return <AuthenticatedAdminLayout />;
}

function AuthenticatedAdminLayout() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const role = useAuthStore((s) => s.role);
  const permissions = useAuthStore((s) => s.permissions);
  const logoutMutation = useLogout();
  // The header bell and the Action Center read the same list of open work, so a
  // cleared queue removes the dot everywhere at once.
  const actionCenter = useActionCenter();
  const { status: realtimeStatus, mode: realtimeMode } = useRealtimeStatus();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // Admin chrome gains elevation after a short scroll and keeps it until the
  // page is nearly back at the top — the band absorbs elastic scrolling so the
  // shadow never strobes while the user works a long table.
  const scrolled = useScrollThreshold({ enter: 24, exit: 6 });

  const headerRef = useRef<HTMLElement | null>(null);
  const accountMenuTriggerRef = useRef<HTMLButtonElement | null>(null);

  useCrossTabSync();
  // Audit F09: the confidential staff traffic moved off the shared `admin`
  // topic onto capability-gated channels (`admin.chats`, `admin.commerce`).
  // The admin shell joins the plain topic as before, and each confidential one
  // only when this session actually holds a capability for it — asking for a
  // channel the server would refuse just burns an auth round-trip.
  const staff = Boolean((role === 'admin' || role === 'manager') && user);
  useTopic('admin', staff);
  useTopic(
    'admin.chats',
    staff && (permissions ?? []).some((p) => CHAT_CAPABILITIES.includes(p as (typeof CHAT_CAPABILITIES)[number])),
  );
  useTopic(
    'admin.commerce',
    staff &&
      (permissions ?? []).some((p) =>
        COMMERCE_CAPABILITIES.includes(p as (typeof COMMERCE_CAPABILITIES)[number]),
      ),
  );

  useLayoutEffect(() => {
    const headerEl = headerRef.current;
    if (!headerEl || typeof document === 'undefined') return;
    const root = document.documentElement;
    const updateOffset = () => {
      const height = Math.ceil(headerEl.getBoundingClientRect().height);
      if (height > 0) {
        root.style.setProperty('--lumex-header-offset', `${height + 16}px`);
      }
    };
    updateOffset();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateOffset) : null;
    ro?.observe(headerEl);
    return () => {
      ro?.disconnect();
      root.style.removeProperty('--lumex-header-offset');
    };
  }, []);

  useEffect(() => {
    return subscribeSessionExpired(() => {
      const nextTarget = encodeURIComponent(`${location.pathname}${location.search}`);
      navigate(`/admin/login?next=${nextTarget}`, { replace: true });
    });
  }, [navigate, location.pathname, location.search]);

  useEffect(() => {
    const onAppNavigate = (event: Event) => {
      const detail = (event as CustomEvent<{ to?: string }>).detail;
      if (detail?.to && detail.to.startsWith('/admin')) {
        navigate(detail.to);
      }
    };
    window.addEventListener('lumex:navigate', onAppNavigate);
    return () => window.removeEventListener('lumex:navigate', onAppNavigate);
  }, [navigate]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (
        !isEditable &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        (e.key === '?' || (e.shiftKey && (e.key === '/' || e.code === 'Slash')))
      ) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  usePageSeo({
    title: t('admin.seoTitle'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  const getPageTitle = (pathname: string): string => {
    if (pathname.startsWith('/admin/content')) {
      const segment = pathname.split('/')[3];
      const titleKey = segment ? CONTENT_TITLE_KEYS[segment] : undefined;
      return titleKey ? t(`admin.cms.kinds.${titleKey}`) : t('admin.sidebar.cms');
    }
    if (pathname.startsWith('/admin/action-center')) return t('adminActionCenter.title');
    if (pathname.startsWith('/admin/products/new')) return t('admin.products.form.newTitle');
    if (pathname.startsWith('/admin/products/')) return t('admin.products.form.editTitle');
    if (pathname.startsWith('/admin/products')) return t('admin.sidebar.products');
    if (pathname.startsWith('/admin/categories')) return t('admin.sidebar.categories');
    if (pathname.startsWith('/admin/brands')) return t('admin.sidebar.brands');
    if (pathname.startsWith('/admin/inventory')) return t('adminExtra.inventoryTitle');
    if (pathname.startsWith('/admin/warehouses')) return t('retail.warehouses');
    if (pathname.startsWith('/admin/transfers')) return t('retail.transfers');
    if (pathname.startsWith('/admin/counts')) return t('retail.counts');
    if (pathname.startsWith('/admin/orders/')) return t('admin.orderDetail');
    if (pathname.startsWith('/admin/orders')) return t('admin.sidebar.orders');
    if (pathname.startsWith('/admin/moderation')) return t('adminExtra.moderationTitle');
    if (pathname.startsWith('/admin/chats')) return t('admin.sidebar.chats');
    if (pathname.startsWith('/admin/outbox')) return t('admin.sidebar.outbox');
    if (pathname.startsWith('/admin/promotions')) return t('admin.sidebar.promotions');
    if (pathname.startsWith('/admin/coupons')) return t('admin.sidebar.coupons');
    if (pathname.startsWith('/admin/users')) return t('admin.sidebar.users');
    if (pathname.startsWith('/admin/settings')) return t('admin.sidebar.settings');
    if (pathname.startsWith('/admin/audit')) return t('adminExtra.auditTitle');
    if (pathname.startsWith('/admin/finance')) return t('finance.title');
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
    } else if (pathname.startsWith('/admin/content') && pathname !== '/admin/content') {
      items.push({ label: t('admin.sidebar.cms'), to: '/admin/content' });
      items.push({ label: getPageTitle(pathname) });
    } else {
      items.push({ label: getPageTitle(pathname) });
    }
    return items;
  }, [location.pathname, t]);

  if (!user || (role !== 'admin' && role !== 'manager')) {
    const nextTarget = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/admin/login?next=${nextTarget}`} replace />;
  }

  const handleLogout = async () => {
    if (logoutMutation.isPending) return;
    try {
      await logoutMutation.mutateAsync();
      navigate('/admin/login', { replace: true });
    } catch { toast.error(t('common.error')); }
  };

  const roleLabel =
    role === 'admin' ? t('admin.roleAdmin') : t('admin.roleManager');
  const attentionCount = actionCenter.summary.total;
  const notificationTitle =
    attentionCount > 0
      ? t('admin.notifications.attention', { count: attentionCount })
      : t('admin.notifications.allGood');

  return (
    <div className="lumex-admin-surface flex min-h-dvh bg-bg-page text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-(--lumex-z-skip-link) focus:rounded-control focus:bg-lime-400 focus:px-4 focus:py-2 focus:text-small focus:font-semibold focus:text-graphite-900 focus:shadow-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
      >
        {t('accessibility.skipToContent')}
      </a>
      <AdminSidebar mobileOpen={mobileOpen} onMobileOpenChange={setMobileOpen} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header
          ref={headerRef}
          data-admin-chrome
          data-sticky-header
          className={cn(
            'sticky top-0 z-30 flex min-h-16 items-center justify-between gap-2 border-b border-border-subtle bg-surface/95 px-3 py-2 backdrop-blur-sm transition-shadow duration-(--motion-hover) motion-reduce:transition-none sm:gap-3 sm:px-6',
            scrolled && 'shadow-1',
          )}
        >
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-11 shrink-0 transition-transform duration-(--motion-button) active:scale-95 motion-reduce:transition-none motion-reduce:transform-none motion-reduce:active:scale-100 sm:size-9 lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label={t('admin.common.menu')}
            >
              <Menu className="size-5" />
            </Button>
            {/* The page `h1` right below the bar names the current screen, so a
                second label here only repeated it — and, squeezed between the
                header buttons, collapsed the long Armenian titles to two letters
                and an ellipsis. Full breadcrumbs return at sm+. */}
            <AdminBreadcrumb items={breadcrumbs} className="hidden sm:block" />
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setSearchOpen(true)}
              className="size-11 px-0 sm:h-9 sm:w-auto sm:px-3"
            >
              <Search className="size-4 text-ink-muted" aria-hidden="true" />
              <span className="sr-only">{t('admin.perfection.globalSearchTitle')}</span>
              <span className="hidden text-caption text-ink-muted md:inline" aria-hidden="true">
                {t('admin.perfection.searchShortcut')}
              </span>
            </Button>

            <Button
              variant="ghost"
              size="icon-sm"
              className="relative size-11 sm:size-9"
              nativeButton={false}
              render={
                <Link
                  to="/admin/action-center"
                  title={notificationTitle}
                  aria-label={`${t('admin.notifications.label')}: ${notificationTitle}`}
                />
              }
            >
              <Bell className="size-4 text-ink-muted" aria-hidden="true" />
              {attentionCount > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute top-2 right-2 size-2 rounded-full bg-status-warning ring-2 ring-surface"
                />
              )}
            </Button>

            <div
              role="status"
              aria-live="polite"
              data-testid="admin-realtime-status"
              title={`${realtimeMode === 'websocket' ? t('admin.realtime.modeWs') : t('admin.realtime.modeBroadcast')}: ${t(`admin.realtime.${realtimeStatus}`)}`}
              className="inline-flex items-center gap-1.5 rounded-control px-2 py-1 text-caption font-medium text-ink-muted transition-colors duration-(--motion-hover) motion-reduce:transition-none sm:gap-2"
            >
              <span
                aria-hidden="true"
                className={cn(
                  'size-2 shrink-0 rounded-full transition-colors duration-(--motion-hover) motion-reduce:transition-none',
                  realtimeStatus === 'online'
                    ? 'bg-status-success'
                    : realtimeStatus === 'reconnecting' || realtimeStatus === 'connecting'
                      ? 'bg-status-warning motion-safe:animate-pulse'
                      : 'bg-status-danger',
                )}
              />
              <span className="sr-only sm:not-sr-only">
                {t(`admin.realtime.${realtimeStatus}`)}
                <span className="ml-1 hidden text-micro text-ink-muted xl:inline">
                  · {realtimeMode === 'websocket' ? t('admin.realtime.modeWs') : t('admin.realtime.modeBroadcast')}
                </span>
              </span>
            </div>

            <LanguageSwitch compact />
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    ref={accountMenuTriggerRef}
                    variant="ghost"
                    className="min-h-11 gap-2 px-2"
                  />
                }
              >
                <span className="sr-only md:hidden">{user.name} {roleLabel}</span>
                <span className="flex size-8 items-center justify-center rounded-small bg-surface-soft text-ink"><UserRound className="size-5" aria-hidden="true" /></span>
                <span className="hidden max-w-36 text-left md:block">
                  <span className="block truncate text-caption font-semibold">{user.name}</span>
                  <span className="block text-micro text-ink-muted">{roleLabel}</span>
                </span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="lumex-admin-surface w-64">
                <div className="border-b border-border-subtle px-3 py-3">
                  <p className="break-words text-small font-semibold">{user.name}</p>
                  <p className="text-caption text-ink-muted">{roleLabel}</p>
                </div>
                <DropdownMenuItem render={<Link to="/" />}><Store aria-hidden="true" />{t('admin.backToStore')}</DropdownMenuItem>
                <DropdownMenuItem onClick={() => window.requestAnimationFrame(() => setShortcutsOpen(true))}><HelpCircle aria-hidden="true" />{t('admin.perfection.shortcutsTitle')}</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" disabled={logoutMutation.isPending} onClick={() => void handleLogout()}><LogOut aria-hidden="true" />{t('auth.logout')}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main
          id="main-content"
          tabIndex={-1}
          className="min-w-0 flex-1 outline-none"
        >
          <div className="mx-auto w-full max-w-[1600px] px-3 py-5 sm:px-5 sm:py-6 lg:px-6 xl:px-8">
            <AdminErrorBoundary resetKey={location.pathname}>
              <Suspense fallback={<PageLoader />}>
                <PageTransition key={location.pathname} mode="subtle">
                  <RequireCapability>
                    <Outlet />
                  </RequireCapability>
                </PageTransition>
              </Suspense>
            </AdminErrorBoundary>
          </div>
        </main>
      </div>
      <GlobalSearchModal open={searchOpen} onOpenChange={setSearchOpen} />

      <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
        <DialogContent
          data-testid="admin-shortcuts-dialog"
          finalFocus={accountMenuTriggerRef}
          width="md"
          className="lumex-admin-surface"
        >
          <DialogHeader>
            <DialogTitle>{t('admin.perfection.shortcutsTitle')}</DialogTitle>
            <DialogDescription>
              {t('admin.perfection.shortcutsSubtitle')}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="pt-0">
          <div className="divide-y divide-border-subtle text-small">
            {[
              { keys: 'Ctrl / ⌘ + K', label: t('admin.perfection.shortcutGlobalSearch') },
              { keys: '?', label: t('admin.perfection.shortcutHelp') },
              { keys: 'Esc', label: t('admin.perfection.shortcutCloseDialog') },
              { keys: 'Enter / Esc', label: t('admin.perfection.shortcutInlineSave') },
            ].map((item) => (
              <div
                key={item.keys}
                className="flex items-center justify-between gap-3 py-3"
              >
                <span className="text-ink-muted">{item.label}</span>
                <kbd className="rounded-control border border-border-strong bg-surface-muted px-2 py-1 font-mono text-caption font-semibold text-ink">
                  {item.keys}
                </kbd>
              </div>
            ))}
          </div>
          </DialogBody>
        </DialogContent>
      </Dialog>
    </div>
  );
}
