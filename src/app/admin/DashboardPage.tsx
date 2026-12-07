import React, { useState, Suspense } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  Clock,
  MessageSquareWarning,
  Package,
  Percent,
  Plus,
  Receipt,
  ShoppingBag,
  Sparkles,
  Ticket,
  Users,
  X,
} from 'lucide-react';
import { AdminPage } from '../../components/admin/AdminPage';
import { StatsCard } from '../../components/admin/StatsCard';
import { StatusBadge } from '../../components/admin/StatusBadge';
import { ErrorState } from '../../components/common/ErrorState';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import {
  useAdminOrders,
  useAdminProducts,
  useAdminStats,
  useStoreSettings,
} from '../../features/admin';
import { useLumexReducedMotion } from '../../lib/motion';
import { canViewCostPrice } from '../../lib/permissions';
import { cn, formatAmd, formatNumber, formatShortDate, getLocalized } from '../../lib/utils';
import type { AdminStatsPeriod, Locale, OrderStatus } from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';

const DashboardRevenueChart = React.lazy(
  () => import('../../components/admin/DashboardRevenueChart'),
);

function computePercentDelta(current: number, previous: number): number | null {
  if (previous === 0) {
    return current === 0 ? 0 : null;
  }
  return ((current - previous) / previous) * 100;
}

const PERIOD_OPTIONS: { value: AdminStatsPeriod; labelKey: string }[] = [
  { value: 'today', labelKey: 'adminExtra.periodToday' },
  { value: 7, labelKey: 'adminExtra.period7' },
  { value: 30, labelKey: 'adminExtra.period30' },
  { value: 90, labelKey: 'adminExtra.period90' },
];

function OrderStatusSummary({ status }: { status: OrderStatus }) {
  const { t } = useTranslation();
  const query = useAdminOrders({ status, page: 1, pageSize: 1 });
  return (
    <Link to={`/admin/orders?status=${status}`} className="flex min-h-11 items-center justify-between gap-3 rounded-control px-3 py-2 transition-colors duration-150 hover:bg-emerald-50">
      <StatusBadge status={status} dot />
      <div className="text-small font-semibold tabular-nums text-ink">
        {query.isLoading ? <Skeleton className="h-5 w-8" /> : query.isError ? t('customerSpace.dataUnavailable') : formatNumber(query.data?.total ?? 0)}
      </div>
    </Link>
  );
}

export function DashboardPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const lang = useUiStore((s) => s.lang) as Locale;
  const role = useAuthStore((s) => s.role);
  const canSeeCost = canViewCostPrice(role);
  const settingsQuery = useStoreSettings();
  const defaultThreshold = settingsQuery.data?.defaultLowStockThreshold ?? 3;
  const prefersReduced = useLumexReducedMotion();
  const [period, setPeriod] = useState<AdminStatsPeriod>('today');
  const [onboardingDismissed, setOnboardingDismissed] = useState(() => {
    try {
      return localStorage.getItem('lumex_admin_onboarding_v1') === 'dismissed';
    } catch {
      return false;
    }
  });

  const dismissOnboarding = () => {
    setOnboardingDismissed(true);
    try {
      localStorage.setItem('lumex_admin_onboarding_v1', 'dismissed');
    } catch {}
  };

  const statsQuery = useAdminStats(period);
  const recentOrdersQuery = useAdminOrders({
    page: 1,
    pageSize: 5,
    sort: 'createdAt_desc',
  });
  const lowStockQuery = useAdminProducts({
    page: 1,
    pageSize: 5,
    stock: 'low',
    sort: 'stock_asc',
  });
  // Orders whose promised window ends within 2 days or has already passed while
  // still open — `isPromiseAtRisk` treats an overdue promise as at risk too.
  const atRiskOrdersQuery = useAdminOrders({ page: 1, pageSize: 1, atRiskOnly: true });

  if (statsQuery.isError) {
    return (
      <ErrorState
        onRetry={() => {
          void statsQuery.refetch();
          void recentOrdersQuery.refetch();
        }}
      />
    );
  }

  const stats = statsQuery.data;
  const revenueDelta = stats
    ? computePercentDelta(stats.revenue30d, stats.revenue30dPrev)
    : null;
  const ordersDelta = stats
    ? computePercentDelta(stats.orders30d, stats.orders30dPrev)
    : null;
  const aovDelta = stats
    ? computePercentDelta(stats.aov, stats.aovPrev)
    : null;
  const totalModerationPending = stats
    ? stats.pendingReviews + stats.pendingCallbacks
    : 0;
  const totalChatsQueued = stats?.unreadChats ?? 0;
  const totalOutboxQueued = (stats?.queuedOutbox ?? 0) + (stats?.failedOutbox ?? 0);
  const atRiskOrdersCount = atRiskOrdersQuery.data?.total ?? 0;

  const quickActionCards = [
    {
      to: '/admin/products/new',
      icon: Plus,
      title: t('admin.dashboard.quickActions.addProduct'),
      desc: t('admin.products.subtitle'),
    },
    {
      to: '/admin/orders',
      icon: ShoppingBag,
      title: t('admin.dashboard.quickActions.viewOrders'),
      desc: t('admin.orders.subtitle'),
    },
    {
      to: '/admin/coupons?new=1',
      icon: Ticket,
      title: t('admin.dashboard.quickActions.createCoupon'),
      desc: t('admin.coupons.subtitle'),
    },
  ];

  return (
    <AdminPage
      title={t('admin.dashboard.title')}
      subtitle={t('admin.dashboard.subtitle')}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={t('admin.dashboard.chartTitle')}
            className="inline-flex max-w-full flex-wrap gap-1 rounded-control border border-border-subtle bg-surface p-1 shadow-1"
          >
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={String(opt.value)}
                type="button"
                onClick={() => setPeriod(opt.value)}
                aria-pressed={period === opt.value}
                className={cn(
                  'min-h-9 rounded-control px-3 py-1 text-caption font-semibold transition-colors whitespace-nowrap [@media(pointer:coarse)]:min-h-11',
                  period === opt.value
                    ? 'bg-emerald-700 text-white shadow-1'
                    : 'text-ink-muted hover:text-ink',
                )}
              >
                {t(opt.labelKey)}
              </button>
            ))}
          </div>
          <Button
            size="sm"
            variant="default"
            nativeButton={false}
            render={<Link to="/admin/products/new" />}
          >
            <Plus className="size-4" />
            <span>{t('admin.dashboard.quickActions.addProduct')}</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            nativeButton={false}
            render={<Link to="/admin/orders" />}
          >
            <ShoppingBag className="size-4" />
            <span>{t('admin.dashboard.quickActions.viewOrders')}</span>
          </Button>
        </div>
      }
    >
      {!onboardingDismissed && (
        <div
          data-testid="admin-onboarding-banner"
          className="flex flex-col gap-3 rounded-card border border-emerald-200 bg-emerald-50/75 p-4 shadow-1 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-control bg-emerald-700 text-white">
              <Sparkles className="size-4" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-small font-bold text-ink">
                {t('admin.perfection.onboardingTitle')}
              </p>
              <p className="text-caption text-ink-muted">
                {t('admin.perfection.onboardingDesc')}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={dismissOnboarding}
            className="shrink-0 self-start sm:self-center"
          >
            <X className="size-4" aria-hidden="true" />
            <span>{t('admin.perfection.onboardingDismiss')}</span>
          </Button>
        </div>
      )}

      {(atRiskOrdersCount > 0 || (stats && totalModerationPending > 0) || totalChatsQueued > 0 || totalOutboxQueued > 0) && (
        <div
          data-testid="admin-needs-attention"
          className="flex flex-wrap items-center gap-3 rounded-card border border-border-subtle bg-surface p-3 shadow-1"
        >
          {atRiskOrdersCount > 0 && (
            <Link
              to="/admin/orders?atRisk=1"
              data-testid="dashboard-late-orders"
              className="inline-flex min-h-11 items-center gap-2 rounded-control border border-status-warning/40 bg-status-warning/10 px-4 py-2 text-small font-medium text-lumex-warning-text transition-colors hover:bg-status-warning/15 sm:min-h-9"
            >
              <AlertTriangle className="size-4 shrink-0" />
              <span>{t('delivery.admin.ordersAtRiskCount', { count: atRiskOrdersCount })}</span>
            </Link>
          )}

          {stats && totalModerationPending > 0 && (
            <Link
              to="/admin/moderation"
              className="inline-flex min-h-11 items-center gap-2 rounded-control border border-emerald-200 bg-emerald-50 px-4 py-2 text-small font-medium text-emerald-900 transition-colors hover:bg-emerald-100 sm:min-h-9"
            >
              <MessageSquareWarning className="size-4 shrink-0 text-emerald-800" />
              <span>
                {t('adminExtra.moderationPendingNotice', {
                  reviews: stats.pendingReviews,
                  callbacks: stats.pendingCallbacks,
                })}
              </span>
              <ArrowRight className="size-4 shrink-0 text-emerald-800" />
            </Link>
          )}

          {totalChatsQueued > 0 && (
            <Link
              to="/admin/chats"
              className="inline-flex min-h-11 items-center gap-2 rounded-control border border-border-subtle bg-surface-muted px-4 py-2 text-small font-medium text-ink transition-colors hover:border-emerald-600 sm:min-h-9"
            >
              <MessageSquareWarning className="size-4 shrink-0 text-emerald-600" />
              <span>{t('adminExtra.chatsUnreadCount', { count: totalChatsQueued })}</span>
            </Link>
          )}

          {totalOutboxQueued > 0 && (
            <Link
              to="/admin/outbox"
              className="inline-flex min-h-11 items-center gap-2 rounded-control border border-border-subtle bg-surface-muted px-4 py-2 text-small font-medium text-ink transition-colors hover:border-emerald-600 sm:min-h-9"
            >
              <Clock className="size-4 shrink-0 text-emerald-600" />
              <span>{t('adminExtra.outboxQueuedCount', { count: totalOutboxQueued })}</span>
            </Link>
          )}
        </div>
      )}

      {statsQuery.isLoading ? (
        // Reserve the height a real StatsCard settles at (icon row + metric +
        // delta badge inside p-4, ~152px). A 128px placeholder made both rows
        // grow when the data landed and pushed the ~900px chart block down,
        // which was the measurable part of the dashboard's 0.10-0.13 CLS.
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-[9.5rem] rounded-card" />
          ))}
        </div>
      ) : (
        stats && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <StatsCard
              icon={Banknote}
              label={t('adminWorkspace.revenue')}
              value={formatAmd(stats.revenue30d)}
              delta={revenueDelta}
              deltaLabel={t('admin.dashboard.stats.vsPrev')}
            />
            <StatsCard
              icon={ShoppingBag}
              label={t('adminWorkspace.orders')}
              value={formatNumber(stats.orders30d)}
              delta={ordersDelta}
              deltaLabel={t('admin.dashboard.stats.vsPrev')}
            />
            <StatsCard
              icon={Receipt}
              label={t('adminExtra.aovLabel')}
              value={formatAmd(stats.aov)}
              delta={aovDelta}
              deltaLabel={t('admin.dashboard.stats.vsPrev')}
            />
            <StatsCard
              icon={Package}
              to="/admin/products"
              label={t('admin.dashboard.stats.products')}
              value={formatNumber(stats.products.total)}
              sublabel={t('admin.dashboard.stats.inactiveCount', {
                count: stats.products.inactive,
              })}
            />
            {canSeeCost && (
              <StatsCard
                icon={Percent}
                label={t('admin.dashboard.avgMargin')}
                value={`${stats.avgMarginPercent.toFixed(1).replace(/\.0$/, '')}%`}
                sublabel={t('admin.dashboard.stats.products')}
              />
            )}
            <StatsCard
              icon={Users}
              label={t('admin.dashboard.stats.users')}
              value={formatNumber(stats.users.total)}
              sublabel={t('admin.dashboard.stats.newThisMonth', {
                count: stats.users.newThisMonth,
              })}
            />
          </div>
        )
      )}

      {stats && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="flex items-center justify-between rounded-card border border-border-subtle bg-surface px-4 py-3 shadow-1">
            <span className="text-small text-ink-muted">{t('adminExtra.conversionPaidRate')}</span>
            <span className="font-sans font-bold tabular-nums text-emerald-800">
              {stats.conversionProxy.paidOrdersRate}%
            </span>
          </div>
          <div className="flex items-center justify-between rounded-card border border-border-subtle bg-surface px-4 py-3 shadow-1">
            <span className="text-small text-ink-muted">{t('adminExtra.conversionRepeatRate')}</span>
            <span className="font-sans font-bold tabular-nums text-emerald-800">
              {stats.conversionProxy.repeatCustomersRate}%
            </span>
          </div>
          <div className="flex items-center justify-between rounded-card border border-border-subtle bg-surface px-4 py-3 shadow-1">
            <span className="text-small text-ink-muted">{t('adminExtra.conversionFulfillmentRate')}</span>
            <span className="font-sans font-bold tabular-nums text-emerald-800">
              {stats.conversionProxy.fulfillmentRate}%
            </span>
          </div>
        </div>
      )}

      {stats && stats.products.lowStock > 0 && (
        <div className="flex flex-col gap-3 rounded-card border border-status-warning/25 bg-status-warning/10 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="mt-1 flex size-9 shrink-0 items-center justify-center rounded-control bg-status-warning/15 text-lumex-warning-text">
              <AlertTriangle className="size-4" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-small font-semibold text-ink">
                {t('admin.dashboard.lowStockTitleDynamic', {
                  threshold: defaultThreshold,
                })}
              </p>
              <p className="text-caption text-ink-muted">
                {t('admin.dashboard.lowStockDescDynamic', {
                  count: stats.products.lowStock,
                  threshold: defaultThreshold,
                })}
              </p>
              {lowStockQuery.data && lowStockQuery.data.items.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {lowStockQuery.data.items.map((p) => (
                    <Link
                      key={p.id}
                      to={`/admin/products/${p.id}/edit`}
                      className="inline-flex min-h-8 items-center gap-1 rounded-control border border-border-subtle bg-surface px-3 py-1 text-caption text-ink transition-colors hover:border-emerald-600 [@media(pointer:coarse)]:min-h-11"
                    >
                      <span className="max-w-[160px] truncate">
                        {getLocalized(p.name, lang)}
                      </span>
                      <span className="font-mono font-semibold text-lumex-error-text tabular-nums">
                        ({p.stock})
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>

          <Link
            to="/admin/inventory?low=1"
            className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-control border border-border-subtle bg-surface px-4 py-2 text-caption font-semibold text-emerald-800 shadow-1 transition-colors hover:border-emerald-600 hover:bg-emerald-50 sm:min-h-9"
          >
            <span>{t('admin.dashboard.lowStockViewAll')}</span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <Card className="min-w-0 xl:col-span-8">
          <CardHeader className="pb-2">
            <CardTitle>
              {t('admin.dashboard.chartTitle')}
            </CardTitle>
            <p className="text-caption text-ink-muted">{t('adminWorkspace.selectedPeriod', { period: t(PERIOD_OPTIONS.find((option) => option.value === period)?.labelKey ?? 'adminExtra.periodToday') })}</p>
          </CardHeader>
          <CardContent className="p-4 pt-2 sm:p-6 sm:pt-2">
            {statsQuery.isLoading || !stats ? (
              <Skeleton className="h-[220px] w-full rounded-control sm:h-[280px] lg:h-[320px]" />
            ) : (
              <Suspense fallback={<Skeleton className="h-[220px] w-full rounded-control sm:h-[280px] lg:h-[320px]" />}>
                <DashboardRevenueChart
                  data={stats.chart}
                  prefersReducedMotion={prefersReduced}
                />
              </Suspense>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0 xl:col-span-4">
          <CardHeader className="pb-2">
            <CardTitle>{t('adminWorkspace.orderStates')}</CardTitle>
            <p className="text-caption text-ink-muted">{t('adminWorkspace.allTime')}</p>
          </CardHeader>
          <CardContent className="space-y-1 px-3 pb-3">
            {(['new', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled', 'returned'] as const).map((status) => <OrderStatusSummary key={status} status={status} />)}
          </CardContent>
        </Card>

        <Card className="min-w-0 xl:col-span-12">
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
            <CardTitle>
              {t('admin.dashboard.recentOrdersTitle')}
            </CardTitle>
            <Link
              to="/admin/orders"
              className="shrink-0 text-caption font-semibold text-emerald-700 transition-colors hover:underline"
            >
              {t('common.viewAll')}
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {recentOrdersQuery.isLoading ? (
              <div className="space-y-2 p-4">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-11 w-full rounded-control" />
                ))}
              </div>
            ) : recentOrdersQuery.isError ? (
              <ErrorState onRetry={() => void recentOrdersQuery.refetch()} />
            ) : !recentOrdersQuery.data?.items.length ? (
              <p className="px-5 py-8 text-small text-ink-muted">{t('admin.orders.empty')}</p>
            ) : (
              <>
                <div className="divide-y divide-border-subtle sm:hidden">
                  {(recentOrdersQuery.data?.items ?? []).map((order) => (
                    <Link
                      key={order.id}
                      to={`/admin/orders/${order.id}`}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 transition-colors hover:bg-emerald-50/45"
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-caption font-semibold text-ink">
                          {order.id}
                        </p>
                        <p className="truncate text-caption text-ink-muted">
                          {order.customer.name} · {formatShortDate(order.createdAt, lang)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-sans text-small font-semibold tabular-nums text-ink">
                          {formatAmd(order.total)}
                        </span>
                        <StatusBadge status={order.status} dot />
                      </div>
                    </Link>
                  ))}
                </div>
                <div className="hidden overflow-x-auto sm:block">
                  <table className="w-full border-collapse text-left text-small">
                    <thead className="border-y border-border-subtle bg-surface-muted/80 text-micro font-semibold tracking-wider uppercase text-ink-muted">
                      <tr>
                        <th scope="col" className="px-4 py-3">{t('admin.orders.columns.id')}</th>
                        <th scope="col" className="px-3 py-3">{t('admin.orders.columns.customer')}</th>
                        <th scope="col" className="px-3 py-3 text-right">{t('admin.orders.columns.total')}</th>
                        <th scope="col" className="px-4 py-3 text-right">{t('admin.orders.columns.status')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {(recentOrdersQuery.data?.items ?? []).map((order) => (
                        <tr
                          key={order.id}
                          tabIndex={0}
                          onClick={() => navigate(`/admin/orders/${order.id}`)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              navigate(`/admin/orders/${order.id}`);
                            }
                          }}
                          className="cursor-pointer transition-colors hover:bg-emerald-50/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600"
                        >
                          <td className="px-4 py-3">
                            <p className="font-mono text-caption font-semibold text-ink">
                              {order.id}
                            </p>
                            <p className="text-caption text-ink-muted">
                              {formatShortDate(order.createdAt, lang)}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <p className="min-w-0 truncate font-medium text-ink" title={order.customer.name}>
                              {order.customer.name}
                            </p>
                          </td>
                          <td className="px-3 py-3 text-right font-sans font-semibold tabular-nums text-ink">
                            {formatAmd(order.total)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <StatusBadge status={order.status} dot />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {stats && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          <Card className="min-w-0 rounded-card border-border-subtle bg-surface shadow-1">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle>
                {t('adminExtra.topProductsTitle')}
              </CardTitle>
              <Link
                to="/admin/products"
                className="text-caption font-semibold text-emerald-800 transition-colors hover:underline"
              >
                {t('common.viewAll')}
              </Link>
            </CardHeader>
            <CardContent className="p-0">
              {stats.topProducts.length === 0 ? (
                <p className="p-6 text-small text-ink-muted">
                  {t('admin.common.noResults')}
                </p>
              ) : (
                <div className="divide-y divide-border-subtle">
                  {stats.topProducts.map((tp) => (
                    <Link
                      key={tp.productId}
                      to={`/admin/products/${tp.productId}/edit`}
                      className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-emerald-50/45"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-small font-semibold text-ink">
                          {getLocalized(tp.name, lang)}
                        </p>
                        <p className="font-mono text-caption text-ink-muted">
                          {tp.sku}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-sans text-small font-bold tabular-nums text-ink">
                          {formatAmd(tp.revenue)}
                        </p>
                        <span className="text-caption text-ink-muted tabular-nums">
                          {t('adminExtra.unitsSold', { count: tp.unitsSold })}
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="min-w-0 rounded-card border-border-subtle bg-surface shadow-1">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle>
                {t('adminExtra.topCategoriesTitle')}
              </CardTitle>
              <Link
                to="/admin/categories"
                className="text-caption font-semibold text-emerald-800 transition-colors hover:underline"
              >
                {t('common.viewAll')}
              </Link>
            </CardHeader>
            <CardContent className="p-0">
              {stats.topCategories.length === 0 ? (
                <p className="p-6 text-small text-ink-muted">
                  {t('admin.common.noResults')}
                </p>
              ) : (
                <div className="divide-y divide-border-subtle">
                  {stats.topCategories.map((tc) => (
                    <div
                      key={tc.categoryId}
                      className="flex items-center justify-between gap-3 px-5 py-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-small font-semibold text-ink">
                          {getLocalized(tc.name, lang)}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-sans text-small font-bold tabular-nums text-ink">
                          {formatAmd(tc.revenue)}
                        </p>
                        <span className="text-caption text-ink-muted tabular-nums">
                          {tc.unitsSold} {t('adminExtra.unitsShort')}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="min-w-0 rounded-card border-border-subtle bg-surface shadow-1">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle>
                {t('adminExtra.pendingOrdersTitle')}
              </CardTitle>
              <Link
                to="/admin/orders?status=new"
                className="text-caption font-semibold text-emerald-800 transition-colors hover:underline"
              >
                {t('common.viewAll')}
              </Link>
            </CardHeader>
            <CardContent className="p-0">
              {stats.recentPendingOrders.length === 0 ? (
                <p className="p-6 text-small text-ink-muted">
                  {t('admin.orders.empty')}
                </p>
              ) : (
                <div className="divide-y divide-border-subtle">
                  {stats.recentPendingOrders.map((po) => (
                    <Link
                      key={po.id}
                      to={`/admin/orders/${po.id}`}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 transition-colors hover:bg-emerald-50/45 sm:flex-nowrap sm:px-5"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-status-warning/15 text-lumex-warning-text">
                          <Clock className="size-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-mono text-small font-semibold text-ink">
                            {po.id}
                          </p>
                          <p className="truncate text-caption text-ink-muted">
                            {po.customer.name} · {formatShortDate(po.createdAt, lang)}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <span className="font-sans text-small font-bold tabular-nums text-ink">
                          {formatAmd(po.total)}
                        </span>
                        <StatusBadge status={po.status} dot />
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {role === 'admin' && stats && stats.recentAuditLogs.length > 0 && (
        <Card className="rounded-card border-border-subtle bg-surface shadow-1">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle>
              {t('adminExtra.auditFeedTitle')}
            </CardTitle>
            <Link
              to="/admin/audit"
              className="text-caption font-semibold text-emerald-800 transition-colors hover:underline"
            >
              {t('common.viewAll')}
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y divide-border-subtle">
              {stats.recentAuditLogs.slice(0, 5).map((log) => (
                <div key={log.id} className="flex items-center justify-between gap-3 px-5 py-3 text-small">
                  <div className="min-w-0">
                    <p className="font-medium text-ink truncate">
                      <span className="font-semibold text-emerald-800">{log.actorName}</span>{' '}
                      <span className="text-ink-muted">({log.actorRole})</span> — {log.summary}
                    </p>
                    <p className="font-mono text-caption text-ink-muted">
                      {formatShortDate(log.createdAt, lang)} · {log.entityType} ({log.entityId})
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-micro font-semibold text-ink-muted">
                    {log.action}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {quickActionCards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.to}
              to={card.to}
              className="group flex items-center justify-between gap-4 rounded-card border border-border-subtle bg-surface p-5 shadow-1 transition-colors duration-150 hover:border-emerald-200 hover:bg-emerald-50/40"
            >
              <div className="flex min-w-0 items-center gap-4">
                <div className="flex size-11 shrink-0 items-center justify-center rounded-control bg-emerald-50 text-emerald-800 transition-colors group-hover:bg-emerald-700 group-hover:text-white">
                  <Icon className="size-5" aria-hidden="true" />
                </div>
                <div className="min-w-0 space-y-1">
                  <p className="font-heading text-small font-bold text-ink">
                    {card.title}
                  </p>
                  <p className="line-clamp-2 text-caption text-ink-muted">
                    {card.desc}
                  </p>
                </div>
              </div>
              <ArrowRight
                className="size-4 shrink-0 text-ink-muted transition-transform group-hover:translate-x-1 group-hover:text-emerald-800"
                aria-hidden="true"
              />
            </Link>
          );
        })}
      </div>
    </AdminPage>
  );
}
