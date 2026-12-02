import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  Package,
  Percent,
  Plus,
  ShoppingBag,
  Ticket,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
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
} from '../../features/admin';
import { useLumexReducedMotion } from '../../lib/motion';
import { formatAmd, formatNumber, formatShortDate, getLocalized } from '../../lib/utils';
import type { Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

function computePercentDelta(current: number, previous: number): number | null {
  if (previous === 0) {
    return current > 0 ? 100 : 0;
  }
  return ((current - previous) / previous) * 100;
}

export function DashboardPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const lang = useUiStore((s) => s.lang) as Locale;
  const prefersReduced = useLumexReducedMotion();

  const statsQuery = useAdminStats();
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
    <div className="space-y-6">
      <AdminPageHeader
        title={t('admin.dashboard.title')}
        subtitle={t('admin.dashboard.subtitle')}
        actions={
          <>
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
          </>
        }
      />

      {statsQuery.isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-32 rounded-md" />
          ))}
        </div>
      ) : (
        stats && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            <StatsCard
              icon={Banknote}
              label={t('admin.dashboard.stats.revenue30d')}
              value={formatAmd(stats.revenue30d)}
              delta={revenueDelta}
              deltaLabel={t('admin.dashboard.stats.vsPrev')}
            />
            <StatsCard
              icon={ShoppingBag}
              label={t('admin.dashboard.stats.orders30d')}
              value={formatNumber(stats.orders30d)}
              delta={ordersDelta}
              deltaLabel={t('admin.dashboard.stats.vsPrev')}
            />
            <StatsCard
              icon={Package}
              label={t('admin.dashboard.stats.products')}
              value={formatNumber(stats.products.total)}
              sublabel={t('admin.dashboard.stats.inactiveCount', {
                count: stats.products.inactive,
              })}
            />
            <StatsCard
              icon={Percent}
              label={t('admin.dashboard.avgMargin')}
              value={`${stats.avgMarginPercent.toFixed(1).replace(/\.0$/, '')}%`}
              sublabel={t('admin.dashboard.stats.products')}
            />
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

      {stats && stats.products.lowStock > 0 && (
        <div className="flex flex-col gap-3 rounded-md border border-accent-brass/35 bg-accent-brass-soft p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md bg-accent-brass/15 text-status-warning">
              <AlertTriangle className="size-4" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-small font-semibold text-ink">
                {t('admin.dashboard.lowStockTitle')}
              </p>
              <p className="text-caption text-ink-muted">
                {t('admin.dashboard.lowStockDesc', {
                  count: stats.products.lowStock,
                })}
              </p>
              {lowStockQuery.data && lowStockQuery.data.items.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {lowStockQuery.data.items.map((p) => (
                    <Link
                      key={p.id}
                      to={`/admin/products/${p.id}/edit`}
                      className="inline-flex items-center gap-1 rounded-md border border-alabaster-200 bg-alabaster-50 px-2 py-0.5 text-caption text-ink transition-colors hover:border-emerald-600"
                    >
                      <span className="max-w-[160px] truncate">
                        {getLocalized(p.name, lang)}
                      </span>
                      <span className="font-mono font-semibold text-status-danger">
                        ({p.stock})
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>

          <Link
            to="/admin/products?stock=low"
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-alabaster-200 bg-alabaster-50 px-3 py-1.5 text-caption font-semibold text-emerald-700 shadow-1 transition-colors hover:border-emerald-600 hover:bg-emerald-50"
          >
            <span>{t('admin.dashboard.lowStockViewAll')}</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <Card className="rounded-md border-alabaster-200 bg-alabaster-50 shadow-1 xl:col-span-7">
          <CardHeader className="pb-2">
            <CardTitle className="font-serif text-xl font-semibold text-ink">
              {t('admin.dashboard.chartTitle')}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-6 pt-2">
            {statsQuery.isLoading || !stats ? (
              <Skeleton className="h-[320px] w-full rounded-md" />
            ) : (
              <div
                className="h-[320px] w-full"
                role="region"
                aria-label={t('admin.dashboard.chartAriaLabel')}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={stats.chart}
                    margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="lumexRevenueFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--emerald-600)" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="var(--emerald-600)" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      stroke="var(--alabaster-200)"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(val: string) => val.slice(5)}
                      tick={{ fill: 'var(--ink-muted)', fontSize: 11 }}
                      axisLine={{ stroke: 'var(--alabaster-200)' }}
                      tickLine={false}
                      minTickGap={24}
                    />
                    <YAxis
                      tickFormatter={(val: number) =>
                        val >= 1000 ? `${Math.round(val / 1000)}k` : String(val)
                      }
                      tick={{ fill: 'var(--ink-muted)', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={44}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--alabaster-50)',
                        borderColor: 'var(--alabaster-200)',
                        borderRadius: 'var(--radius-md)',
                        boxShadow: 'var(--shadow-level-2)',
                        fontSize: '12px',
                      }}
                      formatter={(val) => [
                        formatAmd(Number(val ?? 0)),
                        t('admin.dashboard.stats.revenue30d'),
                      ]}
                      labelFormatter={(label) => String(label)}
                    />
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      stroke="var(--emerald-700)"
                      strokeWidth={2}
                      fillOpacity={1}
                      fill="url(#lumexRevenueFill)"
                      isAnimationActive={!prefersReduced}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-md border-alabaster-200 bg-alabaster-50 shadow-1 xl:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="font-serif text-xl font-semibold text-ink">
              {t('admin.dashboard.recentOrdersTitle')}
            </CardTitle>
            <Link
              to="/admin/orders"
              className="text-caption font-semibold text-emerald-700 transition-colors hover:underline"
            >
              {t('common.viewAll')}
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {recentOrdersQuery.isLoading ? (
              <div className="space-y-2 p-4">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-11 w-full" />
                ))}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-small">
                  <thead className="border-y border-alabaster-200 bg-alabaster-100 text-overline uppercase text-ink-muted">
                    <tr>
                      <th scope="col" className="px-4 py-2.5">{t('admin.orders.columns.id')}</th>
                      <th scope="col" className="px-3 py-2.5">{t('admin.orders.columns.customer')}</th>
                      <th scope="col" className="px-3 py-2.5 text-right">{t('admin.orders.columns.total')}</th>
                      <th scope="col" className="px-4 py-2.5 text-right">{t('admin.orders.columns.status')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-alabaster-200">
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
                        className="cursor-pointer transition-colors hover:bg-emerald-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600"
                      >
                        <td className="px-4 py-2.5">
                          <p className="font-mono text-caption font-semibold text-ink">
                            {order.id}
                          </p>
                          <p className="text-caption text-ink-muted">
                            {formatShortDate(order.createdAt, lang)}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="max-w-[130px] truncate font-medium text-ink">
                            {order.customer.name}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink">
                          {formatAmd(order.total)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <StatusBadge status={order.status} dot />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {quickActionCards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.to}
              to={card.to}
              className="group flex items-center justify-between gap-4 rounded-md border border-alabaster-200 bg-alabaster-50 p-5 shadow-1 transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-600 hover:shadow-2"
            >
              <div className="flex min-w-0 items-center gap-4">
                <div className="flex size-11 shrink-0 items-center justify-center rounded-md bg-emerald-50 text-emerald-700 transition-colors group-hover:bg-emerald-600 group-hover:text-alabaster-50">
                  <Icon className="size-5" aria-hidden="true" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <p className="text-small font-semibold text-ink">
                    {card.title}
                  </p>
                  <p className="truncate text-caption text-ink-muted">
                    {card.desc}
                  </p>
                </div>
              </div>
              <ArrowRight
                className="size-4 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-emerald-700"
                aria-hidden="true"
              />
            </Link>
          );
        })}
      </div>
    </div>
  );
}
