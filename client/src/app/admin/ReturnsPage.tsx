import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowLeft } from 'lucide-react';
import { AdminPage } from '../../components/admin/AdminPage';
import { DataTable } from '../../components/admin/DataTable';
import { ErrorState } from '../../components/common/ErrorState';
import { SelectionIndicator } from '../../components/common/MotionPrimitives';
import { Button } from '../../components/ui/button';
import { useAdminReturns } from '../../features/admin';
import { formatDateTime } from '../../lib/utils';
import { api } from '../../services/apiClient';
import { RmaConsole } from './RmaConsole';
import { useUiStore } from '../../store/uiStore';
import type { Locale, ReturnRecord } from '../../services/types';

const STATUS_KEYS = ['requested', 'approved', 'rejected', 'received'] as const;

/**
 * §01 — the demo list below reads the IndexedDB `returns` collection. With
 * `VITE_API_TRANSPORT=http` the authoritative RMA lives in ReturnEngine, so the
 * console switches to the server projection instead of showing local rows that
 * the ledger has never seen (mock fallback is not allowed, §6).
 */
export function ReturnsPage() {
  if (api.commerceV7Api.isBackend()) return <RmaConsole />;
  return <DemoReturnsPage />;
}

function DemoReturnsPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const [searchParams] = useSearchParams();
  const orderFilter = searchParams.get('orderId') ?? undefined;
  const [filter, setFilter] = useState<string | undefined>();

  const query = useAdminReturns({
    ...(filter ? { status: filter } : undefined),
    ...(orderFilter ? { orderId: orderFilter } : undefined),
  });

  const columns: ColumnDef<ReturnRecord>[] = [
    { accessorKey: 'id', header: t('retail.returnId') },
    { accessorKey: 'orderId', header: t('retail.orderId'), cell: ({ row }) => (
      <Link to={`/admin/orders/${row.original.orderId}`} className="text-lime-700 underline">{row.original.orderId}</Link>
    )},
    { accessorKey: 'status', header: t('retail.returnStatus'), cell: ({ row }) => (
      <span className={`inline-flex rounded-full px-2 py-0.5 text-caption font-medium ${statusClass(row.original.status)}`}>
        {t(`retail.returnStatusMap.${row.original.status}`)}
      </span>
    )},
    { accessorKey: 'refundStatus', header: t('retail.refundStatus'), cell: ({ row }) => (
      <span>{t(`retail.refundStatusMap.${row.original.refundStatus}`)}</span>
    )},
    { accessorKey: 'reason', header: t('retail.returnReason') },
    { accessorKey: 'createdAt', header: t('retail.date'), cell: ({ row }) => formatDateTime(row.original.createdAt, lang) },
    { id: 'actions', header: '', cell: ({ row }) => (
      <Button variant="secondary" size="sm" nativeButton={false} render={<Link to={`/admin/returns/${row.original.id}`} />}>
        {t('admin.common.view')}
      </Button>
    )},
  ];

  if (query.isError) return <ErrorState onRetry={() => void query.refetch()} />;

  return (
    <AdminPage title={t('retail.returns')} subtitle={t('retail.returnsHint')}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="secondary" nativeButton={false} render={<Link to="/admin/orders" />} size="sm">
          <ArrowLeft className="size-4 mr-1" />{t('retail.backToOrders')}
        </Button>
        <div className="ml-auto flex flex-wrap gap-1 rounded-control bg-surface-muted p-1">
          <button
            type="button"
            onClick={() => setFilter(undefined)}
            className={`relative min-h-9 rounded-control px-3 py-1.5 text-small font-medium transition-colors duration-(--motion-button) active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none ${!filter ? 'text-graphite-900' : 'text-ink-muted hover:text-ink'}`}
          >
            {!filter && (
              <SelectionIndicator
                layoutId="returns-status-filter"
                className="absolute inset-0 rounded-control bg-lime-400 shadow-1"
              />
            )}
            <span className="relative z-10">{t('retail.allStatuses')}</span>
          </button>
          {STATUS_KEYS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setFilter(s)}
              className={`relative min-h-9 rounded-control px-3 py-1.5 text-small font-medium transition-colors duration-(--motion-button) active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none ${filter === s ? 'text-graphite-900' : 'text-ink-muted hover:text-ink'}`}
            >
              {filter === s && (
                <SelectionIndicator
                  layoutId="returns-status-filter"
                  className="absolute inset-0 rounded-control bg-lime-400 shadow-1"
                />
              )}
              <span className="relative z-10">{t(`retail.returnStatusMap.${s}`)}</span>
            </button>
          ))}
        </div>
      </div>
      {orderFilter && (
        <div className="mb-3 flex items-center gap-2 text-small">
          <span className="text-ink-muted">{t('retail.orderId')}: {orderFilter}</span>
          <Button variant="ghost" size="sm" nativeButton={false} render={<Link to="/admin/returns" />} className="h-7 px-2 text-micro">
            {t('retail.allStatuses')}
          </Button>
        </div>
      )}
      <DataTable
        data={query.data ?? []}
        columns={columns}
        isLoading={query.isLoading}
        isFetching={query.isFetching}
      />
    </AdminPage>
  );
}

function statusClass(status: string) {
  switch (status) {
    case 'requested': return 'bg-amber-100 text-amber-800';
    case 'approved': return 'bg-blue-100 text-blue-800';
    case 'received': return 'bg-lime-100 text-lime-700';
    case 'rejected': return 'bg-red-100 text-red-800';
    default: return 'bg-surface-muted text-ink-muted';
  }
}
