import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Package } from 'lucide-react';
import { EmptyState } from '../../../components/common/EmptyState';
import { ErrorState } from '../../../components/common/ErrorState';
import { LumexImage } from '../../../components/common/LumexImage';
import { Money } from '../../../components/common/Money';
import { PageTransition } from '../../../components/common/PageTransition';
import { Pagination } from '../../../components/common/Pagination';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Skeleton } from '../../../components/ui/skeleton';
import { useFocusHeading } from '../../../hooks/useFocusHeading';
import { useMyOrders } from '../../../hooks/useOrders';
import { useProducts } from '../../../hooks/useProducts';
import { ORDER_STATUSES } from '../../../lib/constants';
import { usePageSeo } from '../../../lib/seo';
import { cn, formatShortDate, getLocalized } from '../../../lib/utils';
import type { Locale, OrderStatus } from '../../../services/types';
import { useUiStore } from '../../../store/uiStore';

type FilterTab = 'all' | OrderStatus;
const PAGE_SIZE = 10;

const FILTER_TABS: { key: FilterTab; labelKey: string }[] = [
  { key: 'all', labelKey: 'account.orders.filters.all' },
  { key: 'new', labelKey: 'account.orders.filters.new' },
  { key: 'confirmed', labelKey: 'account.orders.filters.confirmed' },
  { key: 'shipped', labelKey: 'account.orders.filters.shipped' },
  { key: 'delivered', labelKey: 'account.orders.filters.delivered' },
  { key: 'cancelled', labelKey: 'account.orders.filters.cancelled' },
];

export function OrdersPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const headingRef = useFocusHeading();
  const [filter, setFilter] = useState<FilterTab>('all');
  const [page, setPage] = useState(1);

  usePageSeo({
    title: `${t('account.orders.title')} — LUMEX`,
    description: t('pages.homeSeoDesc'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  const ordersQuery = useMyOrders();
  const productsQuery = useProducts({ pageSize: 300, activeOnly: false });

  const productsById = useMemo(() => {
    const items = productsQuery.data?.items ?? [];
    return Object.fromEntries(items.map((p) => [p.id, p]));
  }, [productsQuery.data]);

  const allOrders = ordersQuery.data ?? [];

  const filteredOrders = useMemo(() => {
    if (filter === 'all') return allOrders;
    return allOrders.filter((o) => o.status === filter);
  }, [allOrders, filter]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedOrders = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredOrders.slice(start, start + PAGE_SIZE);
  }, [filteredOrders, safePage]);

  const handleFilterChange = (next: FilterTab) => {
    setFilter(next);
    setPage(1);
  };

  if (ordersQuery.isError) {
    return (
      <PageTransition>
        <ErrorState onRetry={() => void ordersQuery.refetch()} />
      </PageTransition>
    );
  }

  return (
    <PageTransition className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="font-heading text-xl font-bold text-lumex-graphite outline-none"
        >
          {t('account.orders.title')}
        </h1>
      </div>

      {/* Status filter tabs */}
      <div
        role="tablist"
        aria-label={t('account.orders.title')}
        className="flex items-center gap-1.5 overflow-x-auto pb-1"
      >
        {FILTER_TABS.map((tab) => {
          const active = filter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleFilterChange(tab.key)}
              className={cn(
                'shrink-0 rounded-md border px-3 py-1.5 text-small font-medium whitespace-nowrap transition-colors',
                active
                  ? 'border-lumex-amber bg-lumex-amber-soft text-lumex-graphite'
                  : 'border-lumex-mist bg-white text-lumex-stone hover:bg-lumex-sand hover:text-lumex-graphite',
              )}
            >
              {t(tab.labelKey)}
            </button>
          );
        })}
      </div>

      {ordersQuery.isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, idx) => (
            <Skeleton key={idx} className="h-20 w-full rounded-lg" />
          ))}
        </div>
      ) : allOrders.length === 0 ? (
        <EmptyState
          title={t('account.orders.empty')}
          description={t('account.orders.emptyDesc')}
          action={
            <Button nativeButton={false} render={<Link to="/catalog" />}>
              {t('account.orders.emptyCta')}
            </Button>
          }
        />
      ) : filteredOrders.length === 0 ? (
        <EmptyState
          title={t('account.orders.emptyFiltered')}
          description={t('account.orders.emptyDesc')}
          action={
            <Button variant="outline" onClick={() => handleFilterChange('all')}>
              {t('account.orders.filters.all')}
            </Button>
          }
        />
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-hidden rounded-lg border border-lumex-mist bg-white shadow-soft md:block">
            <table className="w-full text-left text-small">
              <thead className="border-b border-lumex-mist bg-lumex-sand/60 text-caption font-semibold text-lumex-stone">
                <tr>
                  <th scope="col" className="px-4 py-3">{t('account.orders.columns.id')}</th>
                  <th scope="col" className="px-4 py-3">{t('account.orders.columns.date')}</th>
                  <th scope="col" className="px-4 py-3">{t('account.orders.columns.items')}</th>
                  <th scope="col" className="px-4 py-3">{t('account.orders.columns.total')}</th>
                  <th scope="col" className="px-4 py-3">{t('account.orders.columns.status')}</th>
                  <th scope="col" className="px-4 py-3 text-right">
                    {t('account.orders.columns.actions')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-lumex-mist">
                {pagedOrders.map((order) => {
                  const firstItem = order.items[0];
                  const firstProduct = firstItem
                    ? productsById[firstItem.productId]
                    : undefined;
                  const itemsCount = order.items.reduce(
                    (sum, item) => sum + item.qty,
                    0,
                  );
                  const statusCfg =
                    ORDER_STATUSES[order.status] ?? ORDER_STATUSES.new;
                  const formattedDate = formatShortDate(order.createdAt, lang);

                  return (
                    <tr
                      key={order.id}
                      className="transition-colors hover:bg-lumex-sand/30"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-sm border border-lumex-mist bg-lumex-sand">
                            {firstProduct?.images[0] ? (
                              <LumexImage
                                src={firstProduct.images[0]}
                                alt={
                                  firstItem
                                    ? getLocalized(firstItem.name, lang)
                                    : order.id
                                }
                                className="size-full object-cover"
                              />
                            ) : (
                              <Package className="size-4 text-lumex-stone" />
                            )}
                          </div>
                          <span className="font-mono font-semibold text-lumex-graphite tabular-nums">
                            {order.id}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-lumex-stone tabular-nums whitespace-nowrap">
                        {formattedDate}
                      </td>
                      <td className="px-4 py-3 text-lumex-graphite tabular-nums">
                        {t('account.orders.itemsCount', { count: itemsCount })}
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-lumex-graphite tabular-nums whitespace-nowrap">
                        <Money amount={order.total} />
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          variant="outline"
                          className={cn('border', statusCfg.colorClass)}
                        >
                          {getLocalized(statusCfg.label, lang)}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          to={`/account/orders/${order.id}`}
                          className="inline-flex items-center gap-1 font-medium text-lumex-graphite underline decoration-lumex-amber underline-offset-4 transition-colors hover:text-lumex-stone whitespace-nowrap"
                        >
                          <span>{t('account.orders.view')}</span>
                          <ArrowRight className="size-3.5" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="space-y-3 md:hidden">
            {pagedOrders.map((order) => {
              const firstItem = order.items[0];
              const firstProduct = firstItem
                ? productsById[firstItem.productId]
                : undefined;
              const itemsCount = order.items.reduce(
                (sum, item) => sum + item.qty,
                0,
              );
              const statusCfg =
                ORDER_STATUSES[order.status] ?? ORDER_STATUSES.new;
              const formattedDate = formatShortDate(order.createdAt, lang);

              return (
                <Link
                  key={order.id}
                  to={`/account/orders/${order.id}`}
                  className="flex items-center gap-3 rounded-lg border border-lumex-mist bg-white p-4 shadow-soft transition-colors hover:border-lumex-amber"
                >
                  <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-sm border border-lumex-mist bg-lumex-sand">
                    {firstProduct?.images[0] ? (
                      <LumexImage
                        src={firstProduct.images[0]}
                        alt={
                          firstItem
                            ? getLocalized(firstItem.name, lang)
                            : order.id
                        }
                        className="size-full object-cover"
                      />
                    ) : (
                      <Package className="size-5 text-lumex-stone" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-small font-semibold text-lumex-graphite tabular-nums">
                        {order.id}
                      </span>
                      <Badge
                        variant="outline"
                        className={cn('border', statusCfg.colorClass)}
                      >
                        {getLocalized(statusCfg.label, lang)}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-caption text-lumex-stone">
                      <span className="tabular-nums">
                        {formattedDate} ·{' '}
                        {t('account.orders.itemsCount', { count: itemsCount })}
                      </span>
                      <span className="font-mono text-small font-semibold text-lumex-graphite tabular-nums">
                        <Money amount={order.total} />
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>

          <Pagination
            page={safePage}
            totalPages={totalPages}
            onPageChange={setPage}
          />
        </>
      )}
    </PageTransition>
  );
}
