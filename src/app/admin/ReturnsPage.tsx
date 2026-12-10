import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowLeft } from 'lucide-react';
import { AdminPage } from '../../components/admin/AdminPage';
import { DataTable } from '../../components/admin/DataTable';
import { ErrorState } from '../../components/common/ErrorState';
import { Button } from '../../components/ui/button';
import { useAdminReturns } from '../../features/admin';
import { formatDateTime } from '../../lib/utils';
import { useUiStore } from '../../store/uiStore';
import type { Locale, ReturnRecord } from '../../services/types';

const STATUS_KEYS = ['requested', 'approved', 'rejected', 'received'] as const;

export function ReturnsPage() {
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
      <Link to={`/admin/orders/${row.original.orderId}`} className="text-emerald-700 underline">{row.original.orderId}</Link>
    )},
    { accessorKey: 'status', header: t('retail.returnStatus'), cell: ({ row }) => (
      <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${statusClass(row.original.status)}`}>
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
        <div className="ml-auto flex flex-wrap gap-1">
          <Button variant={!filter ? 'default' : 'ghost'} size="sm" onClick={() => setFilter(undefined)}>{t('retail.allStatuses')}</Button>
          {STATUS_KEYS.map((s) => (
            <Button key={s} variant={filter === s ? 'default' : 'ghost'} size="sm" onClick={() => setFilter(s)}>
              {t(`retail.returnStatusMap.${s}`)}
            </Button>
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
      />
    </AdminPage>
  );
}

function statusClass(status: string) {
  switch (status) {
    case 'requested': return 'bg-amber-100 text-amber-800';
    case 'approved': return 'bg-blue-100 text-blue-800';
    case 'received': return 'bg-emerald-100 text-emerald-800';
    case 'rejected': return 'bg-red-100 text-red-800';
    default: return 'bg-surface-muted text-ink-muted';
  }
}
