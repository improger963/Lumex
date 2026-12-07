import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Package, Truck } from 'lucide-react';
import { StatusBadge } from '../../../components/admin/StatusBadge';
import { getPaymentStatusTone, StatusPill } from '../../../components/admin/StatusPill';
import { PromisedDates } from '../../../components/delivery/PromisedDates';
import { PAYMENT_STATUSES, SHIPPING_METHODS } from '../../../lib/constants';
import { EmptyState } from '../../../components/common/EmptyState';
import { ErrorState } from '../../../components/common/ErrorState';
import { LumexImage } from '../../../components/common/LumexImage';
import { Money } from '../../../components/common/Money';
import { Pagination } from '../../../components/common/Pagination';
import { Button } from '../../../components/ui/button';
import { Skeleton } from '../../../components/ui/skeleton';
import { useFocusHeading } from '../../../hooks/useFocusHeading';
import { useMyOrders } from '../../../hooks/useOrders';
import { useProductsByIds } from '../../../hooks/useProducts';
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
  { key: 'packed', labelKey: 'order.status.packed' },
  { key: 'shipped', labelKey: 'account.orders.filters.shipped' },
  { key: 'delivered', labelKey: 'account.orders.filters.delivered' },
  { key: 'cancelled', labelKey: 'account.orders.filters.cancelled' },
  { key: 'returned', labelKey: 'order.status.returned' },
];

const VALID_FILTERS = new Set<FilterTab>(FILTER_TABS.map((tab) => tab.key));

export function OrdersPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const headingRef = useFocusHeading();
  const [searchParams, setSearchParams] = useSearchParams();
  const [page, setPage] = useState(1);

  const rawStatus = searchParams.get('status') as FilterTab | null;
  const filter: FilterTab =
    rawStatus && VALID_FILTERS.has(rawStatus) ? rawStatus : 'all';

  usePageSeo({
    title: t('account.orders.title'),
    description: t('pages.homeSeoDesc'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  const ordersQuery = useMyOrders();
  const orderProductIds = useMemo(
    () =>
      (ordersQuery.data ?? []).flatMap((o) =>
        o.items.map((item) => item.productId),
      ),
    [ordersQuery.data],
  );
  const productsQuery = useProductsByIds(orderProductIds, false);

  const productsById = useMemo(() => {
    const items = productsQuery.data ?? [];
    return Object.fromEntries(items.map((p) => [p.id, p]));
  }, [productsQuery.data]);

  const allOrders = ordersQuery.data ?? [];

  const statusCounts = useMemo(() => {
    const counts: Record<FilterTab, number> = {
      all: allOrders.length,
      new: 0,
      confirmed: 0,
      packed: 0,
      shipped: 0,
      delivered: 0,
      cancelled: 0,
      returned: 0,
    };
    for (const order of allOrders) {
      counts[order.status] = (counts[order.status] ?? 0) + 1;
    }
    return counts;
  }, [allOrders]);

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
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        if (next === 'all') {
          params.delete('status');
        } else {
          params.set('status', next);
        }
        return params;
      },
      { replace: true },
    );
    setPage(1);
  };

  if (ordersQuery.isError) {
    return <ErrorState onRetry={() => void ordersQuery.refetch()} />;
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="font-heading text-section font-bold text-ink outline-none"
        >
          {t('account.orders.title')}
        </h1>
        <p className="text-small text-ink-muted">
          {t('account.orders.subtitle')}
        </p>
      </div>

      {/* Horizontal filter tabs */}
      <div
        role="group"
        aria-label={t('account.orders.title')}
        className="flex flex-wrap items-center gap-2 rounded-card border border-border-subtle bg-surface p-3"
      >
        {FILTER_TABS.map((tab) => {
          const active = filter === tab.key;
          const count = statusCounts[tab.key];
          return (
            <button
              key={tab.key}
              type="button"
              aria-pressed={active}
              onClick={() => handleFilterChange(tab.key)}
              className={cn(
                'inline-flex min-h-11 items-center gap-2 rounded-control px-3 py-2 text-small transition-colors duration-150',
                active
                  ? 'bg-emerald-50 font-semibold text-emerald-800 ring-1 ring-emerald-200'
                  : 'font-medium text-ink-muted hover:bg-surface-muted hover:text-ink',
              )}
            >
              <span>{t(tab.labelKey)}</span>
              {!ordersQuery.isLoading && (
                <span
                  className={cn(
                    'inline-flex h-5 min-w-5 items-center justify-center rounded-control px-1 text-micro font-bold leading-none tabular-nums',
                    active
                      ? 'bg-emerald-700 text-white'
                      : 'bg-surface-muted text-ink-muted',
                  )}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {ordersQuery.isLoading ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, idx) => (
            <Skeleton key={idx} className="h-24 w-full rounded-card" />
          ))}
        </div>
      ) : allOrders.length === 0 ? (
        <EmptyState
          compact
          icon={<Package className="size-10" aria-hidden="true" strokeWidth={1.75} />}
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
          compact
          icon={<Package className="size-10" aria-hidden="true" strokeWidth={1.75} />}
          title={t('account.orders.emptyFiltered')}
          description={t('account.orders.emptyDesc')}
          action={
            <Button variant="secondary" onClick={() => handleFilterChange('all')}>
              {t('account.orders.filters.all')}
            </Button>
          }
        />
      ) : (
        <>
          {/* Order cards */}
          <div className="space-y-4">
            {pagedOrders.map((order) => {
              const firstItem = order.items[0];
              const firstProduct = firstItem
                ? productsById[firstItem.productId]
                : undefined;
              const itemsCount = order.items.reduce(
                (sum, item) => sum + item.qty,
                0,
              );
              const formattedDate = formatShortDate(order.createdAt, lang);
              const shippingMethod = SHIPPING_METHODS.find((method) => method.id === order.shipping.method);
              const closedOrder = order.status === 'cancelled' || order.status === 'returned';

              return (
                <article
                  key={order.id}
                  className="space-y-4 rounded-card border border-border-subtle bg-surface p-4 shadow-1 transition-colors duration-200 hover:border-emerald-200 sm:p-5"
                >
                  <div className="flex min-w-0 items-start gap-4">
                    <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-control border border-border-subtle bg-surface p-1">
                      {firstProduct?.images[0] ? (
                        <LumexImage
                          src={firstProduct.images[0]}
                          alt={
                            firstItem
                              ? getLocalized(firstItem.name, lang)
                              : order.id
                          }
                          fit="contain"
                          sizes="64px"
                          className="size-full"
                        />
                      ) : (
                        <Package className="size-6 text-ink-muted" aria-hidden="true" strokeWidth={1.75} />
                      )}
                    </div>

                    <div className="min-w-0 space-y-1">
                      <p className="break-all font-mono text-small font-semibold text-ink tabular-nums">
                        #{order.id}
                      </p>
                      <p className="text-caption text-ink-muted tabular-nums">
                        <time dateTime={order.createdAt}>{formattedDate}</time> ·{' '}
                        {t('account.orders.itemsCount', { count: itemsCount })}
                      </p>
                      {firstItem && <p className="line-clamp-2 text-small text-ink-muted">{getLocalized(firstItem.name, lang)}</p>}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={order.status} dot />
                    <StatusPill tone={getPaymentStatusTone(order.paymentStatus)} dot>{getLocalized(PAYMENT_STATUSES[order.paymentStatus ?? 'unpaid'].label, lang)}</StatusPill>
                  </div>
                  <div className="flex items-start gap-2 rounded-control bg-surface-muted px-3 py-3 text-caption text-ink-muted">
                    <Truck className="size-5 shrink-0 text-emerald-800" aria-hidden="true" strokeWidth={1.75} />
                    <div className="min-w-0 space-y-1">
                      <p className="break-words font-medium text-ink">{shippingMethod ? getLocalized(shippingMethod.label, lang) : order.shipping.method} · {order.shipping.city}</p>
                      {!closedOrder && <PromisedDates minDate={order.promisedMinDate} maxDate={order.promisedMaxDate} />}
                      {!closedOrder && !order.promisedMinDate && order.shipping.eta && <p>{getLocalized(order.shipping.eta, lang)}</p>}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-3">
                    <div className="min-w-0">
                      <p className="text-caption text-ink-muted">{t('checkout.summary.total')}</p>
                      <span className="text-price font-bold text-ink tabular-nums whitespace-nowrap">
                        <Money amount={order.total} />
                      </span>
                    </div>

                    <Link
                      to={`/account/orders/${order.id}`}
                      className="inline-flex min-h-11 items-center gap-2 rounded-control bg-emerald-50 px-3 py-2 text-small font-semibold text-emerald-800 transition-colors duration-150 hover:bg-emerald-100"
                    >
                      <span>{t('account.orders.view')}</span>
                      <ArrowRight className="size-4" aria-hidden="true" strokeWidth={1.75} />
                    </Link>
                  </div>
                </article>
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
    </div>
  );
}
