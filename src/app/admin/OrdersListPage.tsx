import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { ColumnDef, RowSelectionState } from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import { Download, Eye, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import {
  DataTable,
  type DataTableSortState,
} from '../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { StatusBadge } from '../../components/admin/StatusBadge';
import { TablePagination } from '../../components/admin/TablePagination';
import { ErrorState } from '../../components/common/ErrorState';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import {
  useAdminBulkUpdateOrderStatus,
  useAdminOrders,
  useAdminUpdateOrderStatus,
} from '../../features/admin';
import { ORDER_STATUSES } from '../../lib/constants';
import { formatAmd, formatPhone, formatShortDate, getLocalized } from '../../lib/utils';
import { api } from '../../services/apiClient';
import { ApiError, type Locale, type Order, type OrderStatus } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  new: ['confirmed', 'cancelled'],
  confirmed: ['shipped', 'cancelled'],
  shipped: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

const ALL_STATUSES: OrderStatus[] = [
  'new',
  'confirmed',
  'shipped',
  'delivered',
  'cancelled',
];

type OrderSort = 'createdAt_desc' | 'createdAt_asc' | 'total_desc' | 'total_asc';

function parseOrderSort(sort: string | null): DataTableSortState {
  switch (sort) {
    case 'createdAt_asc':
      return { key: 'createdAt', dir: 'asc' };
    case 'total_asc':
      return { key: 'total', dir: 'asc' };
    case 'total_desc':
      return { key: 'total', dir: 'desc' };
    default:
      return { key: 'createdAt', dir: 'desc' };
  }
}

function toOrderSort(next: DataTableSortState): OrderSort {
  if (next.key === 'total') {
    return next.dir === 'asc' ? 'total_asc' : 'total_desc';
  }
  return next.dir === 'asc' ? 'createdAt_asc' : 'createdAt_desc';
}

function escapeCsvCell(val: string | number): string {
  const s = String(val);
  if (/[",\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function OrdersListPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const lang = useUiStore((s) => s.lang) as Locale;

  const qParam = searchParams.get('q') ?? '';
  const statusParam = (searchParams.get('status') ?? '') as OrderStatus | '';
  const fromParam = searchParams.get('from') ?? '';
  const toParam = searchParams.get('to') ?? '';
  const sortParam = (searchParams.get('sort') ?? 'createdAt_desc') as OrderSort;
  const page = Math.max(1, Number(searchParams.get('page') ?? 1) || 1);
  const pageSize = Math.min(50, Math.max(20, Number(searchParams.get('pageSize') ?? 20) || 20));

  const [searchInput, setSearchInput] = useState(qParam);
  const prevQRef = useRef(qParam);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [statusChangeTarget, setStatusChangeTarget] = useState<{
    order: Order;
    nextStatus: OrderStatus;
  } | null>(null);
  const [bulkStatus, setBulkStatus] = useState<OrderStatus>('confirmed');
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);

  useEffect(() => {
    if (prevQRef.current !== qParam) {
      prevQRef.current = qParam;
      setSearchInput(qParam);
    }
  }, [qParam]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const trimmed = searchInput.trim();
      if (trimmed === qParam) return;
      prevQRef.current = trimmed;
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (trimmed) next.set('q', trimmed);
          else next.delete('q');
          next.set('page', '1');
          return next;
        },
        { replace: true },
      );
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, qParam, setSearchParams]);

  const updateParam = (key: string, value: string, resetPage = true) => {
    const next = new URLSearchParams(searchParams);
    if (!value) next.delete(key);
    else next.set(key, value);
    if (resetPage) next.set('page', '1');
    setSearchParams(next);
    setRowSelection({});
  };

  const resetFilters = () => {
    setSearchInput('');
    setSearchParams(new URLSearchParams());
    setRowSelection({});
  };

  const ordersQuery = useAdminOrders({
    q: qParam || undefined,
    status: statusParam || undefined,
    from: fromParam || undefined,
    to: toParam || undefined,
    sort: sortParam,
    page,
    pageSize,
  });

  const updateStatusMutation = useAdminUpdateOrderStatus();
  const bulkUpdateMutation = useAdminBulkUpdateOrderStatus();

  const selectedIds = useMemo(
    () => Object.keys(rowSelection).filter((id) => rowSelection[id]),
    [rowSelection],
  );

  const handleConfirmSingleStatus = async () => {
    if (!statusChangeTarget) return;
    try {
      await updateStatusMutation.mutateAsync({
        id: statusChangeTarget.order.id,
        status: statusChangeTarget.nextStatus,
      });
      toast.success(t('admin.orders.statusUpdatedToast'));
      setStatusChangeTarget(null);
    } catch (err) {
      toast.error(
        err instanceof ApiError && err.code === 'INVALID_STATUS_TRANSITION'
          ? t('admin.orders.invalidTransition')
          : t('common.error'),
      );
    }
  };

  const handleConfirmBulkStatus = async () => {
    if (selectedIds.length === 0) return;
    try {
      await bulkUpdateMutation.mutateAsync({
        ids: selectedIds,
        status: bulkStatus,
      });
      toast.success(t('admin.orders.bulkUpdatedToast'));
      setBulkConfirmOpen(false);
      setRowSelection({});
    } catch (err) {
      toast.error(
        err instanceof ApiError && err.code === 'INVALID_STATUS_TRANSITION'
          ? t('admin.orders.invalidTransition')
          : t('common.error'),
      );
    }
  };

  const handleExportCsv = async () => {
    try {
      const res = await api.adminGetOrders({
        q: qParam || undefined,
        status: statusParam || undefined,
        from: fromParam || undefined,
        to: toParam || undefined,
        sort: sortParam,
        page: 1,
        pageSize: 1000,
      });
      const headers = [
        'Order ID',
        'Date',
        'Customer',
        'Phone',
        'Items',
        'Total AMD',
        'Payment',
        'Status',
      ];
      const rows = res.items.map((o) => [
        escapeCsvCell(o.id),
        escapeCsvCell(o.createdAt),
        escapeCsvCell(o.customer.name),
        escapeCsvCell(o.customer.phone),
        escapeCsvCell(o.items.reduce((s, i) => s + i.qty, 0)),
        escapeCsvCell(o.total),
        escapeCsvCell(o.payment),
        escapeCsvCell(o.status),
      ]);
      const csv = `\uFEFF${[headers.join(','), ...rows.map((r) => r.join(','))].join('\n')}`;
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `lumex-orders-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success(t('admin.orders.exportedToast'));
    } catch {
      toast.error(t('common.error'));
    }
  };

  const columns = useMemo<ColumnDef<Order, unknown>[]>(
    () => [
      {
        id: 'select',
        header: ({ table }) => (
          <Checkbox
            checked={table.getIsAllPageRowsSelected()}
            onCheckedChange={(val) => table.toggleAllPageRowsSelected(Boolean(val))}
            aria-label="Select all"
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            checked={row.getIsSelected()}
            onCheckedChange={(val) => row.toggleSelected(Boolean(val))}
            aria-label={row.original.id}
          />
        ),
      },
      {
        id: 'id',
        header: t('admin.orders.columns.id'),
        cell: ({ row }) => (
          <Link
            to={`/admin/orders/${row.original.id}`}
            className="font-mono font-semibold text-lumex-graphite hover:text-lumex-amber-hover"
          >
            {row.original.id}
          </Link>
        ),
      },
      {
        id: 'createdAt',
        header: t('admin.orders.columns.date'),
        meta: { sortKey: 'createdAt' },
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-lumex-stone">
            {formatShortDate(row.original.createdAt, lang)}
          </span>
        ),
      },
      {
        id: 'customer',
        header: t('admin.orders.columns.customer'),
        cell: ({ row }) => (
          <div className="min-w-[140px]">
            <p className="font-medium text-lumex-graphite">
              {row.original.customer.name}
            </p>
            <p className="font-mono text-caption text-lumex-stone">
              {formatPhone(row.original.customer.phone)}
            </p>
          </div>
        ),
      },
      {
        id: 'items',
        header: t('admin.orders.columns.items'),
        meta: { align: 'center' },
        cell: ({ row }) => (
          <span className="font-mono tabular-nums">
            {row.original.items.reduce((sum, i) => sum + i.qty, 0)}
          </span>
        ),
      },
      {
        id: 'total',
        header: t('admin.orders.columns.total'),
        meta: { sortKey: 'total', align: 'right' },
        cell: ({ row }) => (
          <span className="font-mono font-semibold tabular-nums whitespace-nowrap">
            {formatAmd(row.original.total)}
          </span>
        ),
      },
      {
        id: 'payment',
        header: t('admin.orders.columns.payment'),
        cell: ({ row }) => (
          <Badge variant="outline" className="whitespace-nowrap">
            {row.original.payment === 'cash_on_delivery'
              ? t('checkout.payment.cash')
              : t('checkout.payment.transfer')}
          </Badge>
        ),
      },
      {
        id: 'status',
        header: t('admin.orders.columns.status'),
        cell: ({ row }) => {
          const order = row.original;
          const allowed = ALLOWED_TRANSITIONS[order.status] ?? [];
          if (allowed.length === 0) {
            return <StatusBadge status={order.status} />;
          }
          return (
            <div className="flex items-center gap-2" data-stop-row-click>
              <select
                value={order.status}
                onChange={(e) => {
                  const nextStatus = e.target.value as OrderStatus;
                  if (nextStatus !== order.status) {
                    setStatusChangeTarget({ order, nextStatus });
                  }
                }}
                aria-label={t('admin.orders.columns.status')}
                className="h-8 rounded-md border border-lumex-mist bg-white px-2 text-caption font-medium text-lumex-graphite focus:outline-none focus:ring-2 focus:ring-lumex-amber"
              >
                <option value={order.status}>
                  {getLocalized(ORDER_STATUSES[order.status].label, lang)}
                </option>
                {allowed.map((st) => (
                  <option key={st} value={st}>
                    → {getLocalized(ORDER_STATUSES[st].label, lang)}
                  </option>
                ))}
              </select>
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: t('admin.orders.columns.actions'),
        meta: { align: 'right' },
        cell: ({ row }) => (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => navigate(`/admin/orders/${row.original.id}`)}
            aria-label={t('admin.common.view')}
          >
            <Eye className="size-4" />
          </Button>
        ),
      },
    ],
    [lang, t, navigate],
  );

  const hasFilters = Boolean(qParam || statusParam || fromParam || toParam);

  if (ordersQuery.isError) {
    return <ErrorState onRetry={() => void ordersQuery.refetch()} />;
  }

  return (
    <div className="space-y-4 pb-20">
      <AdminPageHeader
        title={t('admin.orders.title')}
        subtitle={t('admin.orders.subtitle')}
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleExportCsv()}
          >
            <Download className="size-4" />
            <span>{t('admin.orders.exportCsv')}</span>
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-2.5 rounded-lg border border-lumex-mist bg-white p-3 sm:grid-cols-2 lg:grid-cols-12">
        <div className="relative lg:col-span-4">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-lumex-stone" />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t('admin.orders.searchPlaceholder')}
            className="pl-9"
          />
        </div>

        <select
          value={statusParam}
          onChange={(e) => updateParam('status', e.target.value)}
          aria-label={t('admin.orders.columns.status')}
          className="h-9 rounded-md border border-lumex-mist bg-white px-2.5 text-small text-lumex-graphite focus:outline-none focus:ring-2 focus:ring-lumex-amber lg:col-span-3"
        >
          <option value="">
            {t('admin.orders.columns.status')}: {t('admin.common.all')}
          </option>
          {ALL_STATUSES.map((st) => (
            <option key={st} value={st}>
              {getLocalized(ORDER_STATUSES[st].label, lang)}
            </option>
          ))}
        </select>

        <Input
          type="date"
          value={fromParam}
          onChange={(e) => updateParam('from', e.target.value)}
          aria-label={t('admin.orders.fromDate')}
          title={t('admin.orders.fromDate')}
          className="lg:col-span-2"
        />

        <div className="flex gap-2 lg:col-span-3">
          <Input
            type="date"
            value={toParam}
            onChange={(e) => updateParam('to', e.target.value)}
            aria-label={t('admin.orders.toDate')}
            title={t('admin.orders.toDate')}
            className="min-w-0 flex-1"
          />
          {hasFilters && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={resetFilters}
              aria-label={t('admin.common.reset')}
            >
              <X className="size-4" />
            </Button>
          )}
        </div>
      </div>

      <DataTable
        data={ordersQuery.data?.items ?? []}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={ordersQuery.isLoading}
        rowSelection={rowSelection}
        onRowSelectionChange={setRowSelection}
        sort={parseOrderSort(sortParam)}
        onSortChange={(next) => updateParam('sort', toOrderSort(next), false)}
        onRowClick={(order) => navigate(`/admin/orders/${order.id}`)}
        emptyState={
          <EmptyStateAdmin
            title={t('admin.orders.empty')}
            description={t('admin.orders.emptyDesc')}
            action={
              hasFilters ? (
                <Button variant="outline" size="sm" onClick={resetFilters}>
                  {t('admin.common.reset')}
                </Button>
              ) : undefined
            }
          />
        }
      />

      {ordersQuery.data && (
        <TablePagination
          page={ordersQuery.data.page}
          pageSize={ordersQuery.data.pageSize}
          total={ordersQuery.data.total}
          totalPages={ordersQuery.data.totalPages}
          pageSizeOptions={[20, 50]}
          onPageChange={(p) => updateParam('page', String(p), false)}
          onPageSizeChange={(ps) => {
            const next = new URLSearchParams(searchParams);
            next.set('pageSize', String(ps));
            next.set('page', '1');
            setSearchParams(next);
          }}
        />
      )}

      {selectedIds.length > 0 && (
        <div
          aria-live="polite"
          className="fixed right-4 bottom-4 left-4 z-30 mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-3 rounded-lg border border-lumex-amber bg-white px-4 py-3 shadow-hover lg:left-64"
        >
          <span className="text-small font-semibold text-lumex-graphite">
            {t('admin.common.selected', { count: selectedIds.length })}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulkStatus}
              onChange={(e) => setBulkStatus(e.target.value as OrderStatus)}
              aria-label={t('admin.orders.bulkStatus')}
              className="h-8 rounded-md border border-lumex-mist bg-white px-2 text-small text-lumex-graphite focus:outline-none focus:ring-2 focus:ring-lumex-amber"
            >
              {(['confirmed', 'shipped', 'delivered', 'cancelled'] as OrderStatus[]).map(
                (st) => (
                  <option key={st} value={st}>
                    {getLocalized(ORDER_STATUSES[st].label, lang)}
                  </option>
                ),
              )}
            </select>
            <Button
              type="button"
              size="sm"
              onClick={() => setBulkConfirmOpen(true)}
            >
              {t('admin.orders.bulkStatus')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setRowSelection({})}
            >
              {t('admin.common.clearSelection')}
            </Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(statusChangeTarget)}
        onOpenChange={(open) => {
          if (!open) setStatusChangeTarget(null);
        }}
        title={t('admin.orders.statusChangeTitle')}
        description={
          statusChangeTarget
            ? t('admin.orders.statusChangeDesc', {
                id: statusChangeTarget.order.id,
                status: getLocalized(
                  ORDER_STATUSES[statusChangeTarget.nextStatus].label,
                  lang,
                ),
              })
            : undefined
        }
        variant={
          statusChangeTarget?.nextStatus === 'cancelled' ? 'destructive' : 'default'
        }
        loading={updateStatusMutation.isPending}
        onConfirm={() => void handleConfirmSingleStatus()}
      />

      <ConfirmDialog
        open={bulkConfirmOpen}
        onOpenChange={setBulkConfirmOpen}
        title={t('admin.orders.bulkConfirmTitle')}
        description={t('admin.orders.bulkConfirmDesc', {
          count: selectedIds.length,
          status: getLocalized(ORDER_STATUSES[bulkStatus].label, lang),
        })}
        variant={bulkStatus === 'cancelled' ? 'destructive' : 'default'}
        loading={bulkUpdateMutation.isPending}
        onConfirm={() => void handleConfirmBulkStatus()}
      />
    </div>
  );
}
