import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import type {
  ColumnDef,
  RowSelectionState,
  VisibilityState,
} from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import { Columns3, Download, Eye, FileText, Rows3, Search } from 'lucide-react';
import { toast } from 'sonner';
import { AdminFilters, type AdminFilterChip } from '../../components/admin/AdminFilters';
import { SavedViews } from '../../components/admin/SavedViews';
import { AdminPage } from '../../components/admin/AdminPage';
import { AdminTable } from '../../components/admin/AdminTable';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { ErrorState } from '../../components/common/ErrorState';
import { PresenceFade, SelectionIndicator } from '../../components/common/MotionPrimitives';
import type { DataTableSortState } from '../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { StatusBadge } from '../../components/admin/StatusBadge';
import { StatusDropdown } from '../../components/admin/StatusDropdown';
import {
  getPaymentStatusTone,
  StatusPill,
} from '../../components/admin/StatusPill';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '../../components/ui/sheet';
import {
  useAdminBulkUpdateOrderStatus,
  useAdminOrders,
  useAdminUpdateOrderStatus,
  useStoreSettings,
} from '../../features/admin';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useVirtualKeyboardOpen } from '../../hooks/useVirtualKeyboardOpen';
import { ORDER_STATUSES, ORDER_TRANSITIONS, PAYMENT_METHODS, PAYMENT_STATUSES } from '../../lib/constants';
import { formatDeliveryDate, isPromiseAtRisk, isPromiseOverdue } from '../../lib/delivery';
import { escapeCsvCell } from '../../lib/csv';
import { enterExitSlideUp, useLumexVariants } from '../../lib/motion';
import { queryKeys } from '../../lib/queryKeys';
import { cn, formatAmd, formatCompactDate, formatPhone, formatShortDate, getLocalized } from '../../lib/utils';
import { api } from '../../services/apiClient';
import { getRealtimeClient, useRealtimeEvent } from '../../services/realtime';
import {
  ApiError,
  type Locale,
  type Order,
  type OrderStatus,
  type PaymentMethod,
  type PaymentStatus,
} from '../../services/types';
import { useUiStore } from '../../store/uiStore';

const ALL_STATUSES: OrderStatus[] = [
  'new',
  'confirmed',
  'packed',
  'shipped',
  'delivered',
  'cancelled',
  'returned',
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

export function OrdersListPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const lang = useUiStore((s) => s.lang) as Locale;
  const bulkVariants = useLumexVariants(enterExitSlideUp);

  const qParam = searchParams.get('q') ?? '';
  const statusParam = (searchParams.get('status') ?? '') as OrderStatus | '';
  const paymentParam = (searchParams.get('payment') ?? '') as PaymentMethod | '';
  const paymentStatusParam = (searchParams.get('paymentStatus') ?? '') as
    | PaymentStatus
    | '';
  const fromParam = searchParams.get('from') ?? '';
  const toParam = searchParams.get('to') ?? '';
  const lateParam = searchParams.get('late') === '1';
  const atRiskParam = searchParams.get('atRisk') === '1';
  const sortParam = (searchParams.get('sort') ?? 'createdAt_desc') as OrderSort;
  const page = Math.max(1, Number(searchParams.get('page') ?? 1) || 1);
  const pageSize = Math.min(100, Math.max(20, Number(searchParams.get('pageSize') ?? 20) || 20));

  const [searchInput, setSearchInput] = useState(qParam);
  const prevQRef = useRef(qParam);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({
    createdAt: true,
    items: true,
    payment: true,
  });
  const [density, setDensity] = useState<'comfortable' | 'compact'>(() => {
    try {
      return localStorage.getItem('lumex_admin_table_density') === 'compact'
        ? 'compact'
        : 'comfortable';
    } catch {
      return 'comfortable';
    }
  });
  const toggleDensity = () => {
    setDensity((prev) => {
      const next = prev === 'comfortable' ? 'compact' : 'comfortable';
      try {
        localStorage.setItem('lumex_admin_table_density', next);
      } catch {}
      return next;
    });
  };
  const [pendingNewOrders, setPendingNewOrders] = useState(0);
  const [statusChangeTarget, setStatusChangeTarget] = useState<{
    order: Order;
    nextStatus: OrderStatus;
  } | null>(null);
  const [bulkStatus, setBulkStatus] = useState<OrderStatus>('confirmed');
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkCancelReason, setBulkCancelReason] = useState('');
  const [quickViewOrder, setQuickViewOrder] = useState<Order | null>(null);

  useEffect(() => {
    const client = getRealtimeClient();
    client.suppressAutoQueryInvalidation('order.created', true);
    return () => {
      client.suppressAutoQueryInvalidation('order.created', false);
    };
  }, []);

  useRealtimeEvent('order.created', () => {
    setPendingNewOrders((count) => count + 1);
  });

  const handleShowNewOrders = () => {
    setPendingNewOrders(0);
    void queryClient.invalidateQueries({ queryKey: queryKeys.admin.orders });
    void queryClient.invalidateQueries({ queryKey: queryKeys.admin.stats() });
  };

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

  const applySavedView = (query: string) => {
    const next = new URLSearchParams(query);
    setSearchInput(next.get('q') ?? '');
    setSearchParams(next);
    setRowSelection({});
  };

  const { data: storeSettings } = useStoreSettings();

  const ordersQuery = useAdminOrders({
    q: qParam || undefined,
    status: statusParam || undefined,
    payment: paymentParam || undefined,
    paymentStatus: paymentStatusParam || undefined,
    from: fromParam || undefined,
    to: toParam || undefined,
    lateOnly: lateParam || undefined,
    atRiskOnly: atRiskParam || undefined,
    sort: sortParam,
    page,
    pageSize,
  });

  // Tab-badge counts (audit F32): the unfiltered directory reads the cached
  // `/admin/orders/counters` aggregate (one request); a filtered console keeps
  // one `pageSize: 1` probe per tab, since the server's `total` is the badge and
  // no matching order has to be fetched just to be counted. Order/return
  // mutations invalidate these keys with the rest of the order family.
  const countFilters = useMemo(
    () => ({
      q: qParam || undefined,
      payment: paymentParam || undefined,
      paymentStatus: paymentStatusParam || undefined,
      from: fromParam || undefined,
      to: toParam || undefined,
    }),
    [qParam, paymentParam, paymentStatusParam, fromParam, toParam],
  );

  const unfilteredDirectory = useMemo(
    () =>
      !qParam && !paymentParam && !paymentStatusParam && !fromParam && !toParam,
    [qParam, paymentParam, paymentStatusParam, fromParam, toParam],
  );

  const statusCountsQuery = useQuery({
    queryKey: queryKeys.admin.orderStatusCountsList(countFilters),
    queryFn: async () => {
      if (unfilteredDirectory) {
        const counters = await api.adminGetOrderCounters();
        return {
          all: counters.total,
          ...Object.fromEntries(
            ALL_STATUSES.map((status) => [status, counters.status[status] ?? 0]),
          ),
        } as Record<string, number>;
      }
      const tabs = ['all', ...ALL_STATUSES] as const;
      const entries = await Promise.all(
        tabs.map(async (tab) => {
          const res = await api.adminGetOrders({
            ...countFilters,
            status: tab === 'all' ? undefined : tab,
            page: 1,
            pageSize: 1,
          });
          return [tab, res.total ?? 0] as const;
        }),
      );
      return Object.fromEntries(entries) as Record<string, number>;
    },
    staleTime: 60_000,
  });

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { all: 0 };
    for (const status of ALL_STATUSES) counts[status] = 0;
    return { ...counts, ...(statusCountsQuery.data ?? {}) };
  }, [statusCountsQuery.data]);

  const updateStatusMutation = useAdminUpdateOrderStatus();
  const bulkUpdateMutation = useAdminBulkUpdateOrderStatus();

  const selectedIds = useMemo(
    () => Object.keys(rowSelection).filter((id) => rowSelection[id]),
    [rowSelection],
  );
  const keyboardOpen = useVirtualKeyboardOpen(selectedIds.length > 0);

  const handleConfirmSingleStatus = async () => {
    if (!statusChangeTarget) return;
    try {
      await updateStatusMutation.mutateAsync({
        id: statusChangeTarget.order.id,
        status: statusChangeTarget.nextStatus,
        expectedVersion: statusChangeTarget.order.version,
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
    if (bulkStatus === 'cancelled' && bulkCancelReason.trim().length < 3) {
      toast.error(t('admin.orders.detail.cancelReasonRequired'));
      return;
    }
    try {
      await bulkUpdateMutation.mutateAsync({
        ids: selectedIds,
        status: bulkStatus,
        reason: bulkStatus === 'cancelled' ? bulkCancelReason.trim() : undefined,
      });
      toast.success(t('admin.orders.bulkUpdatedToast'));
      setBulkConfirmOpen(false);
      setBulkCancelReason('');
      setRowSelection({});
    } catch (err) {
      toast.error(
        err instanceof ApiError && err.code === 'INVALID_STATUS_TRANSITION'
          ? t('admin.orders.invalidTransition')
          : err instanceof ApiError && err.code === 'RETURN_REVIEW_REQUIRED'
            ? t('admin.orders.returnReviewRequired')
            : t('common.error'),
      );
    }
  };

  const handleExportCsv = async () => {
    const baseParams = {
      q: qParam || undefined,
      status: statusParam || undefined,
      payment: paymentParam || undefined,
      paymentStatus: paymentStatusParam || undefined,
      from: fromParam || undefined,
      to: toParam || undefined,
      lateOnly: lateParam || undefined,
      atRiskOnly: atRiskParam || undefined,
      sort: sortParam,
    };
    try {
      const firstPage = await api.adminGetOrders({
        ...baseParams,
        page: 1,
        pageSize: 1000,
      });
      const allOrders: Order[] = [...firstPage.items];
      for (let p = 2; p <= firstPage.totalPages; p++) {
        const nextPage = await api.adminGetOrders({
          ...baseParams,
          page: p,
          pageSize: 1000,
        });
        allOrders.push(...nextPage.items);
      }
      const headers = [
        'Order ID',
        'Date',
        'Customer',
        'Phone',
        'Items',
        'Total AMD',
        'Payment',
        'Payment Status',
        'Status',
        'Promised Min',
        'Promised Max',
      ];
      const rows = allOrders.map((o) => [
        escapeCsvCell(o.id),
        escapeCsvCell(o.createdAt),
        escapeCsvCell(o.customer.name),
        escapeCsvCell(o.customer.phone),
        escapeCsvCell(o.items.reduce((s, i) => s + i.qty, 0)),
        escapeCsvCell(o.total),
        escapeCsvCell(o.payment),
        escapeCsvCell(o.paymentStatus ?? 'unpaid'),
        escapeCsvCell(o.status),
        escapeCsvCell(o.promisedMinDate ?? ''),
        escapeCsvCell(o.promisedMaxDate ?? ''),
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
            aria-label={t('admin.common.selectAll')}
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
        meta: { sticky: true },
        cell: ({ row }) => (
          <Link
            to={`/admin/orders/${row.original.id}`}
            onClick={(e) => e.stopPropagation()}
            className="font-mono font-semibold whitespace-nowrap text-lime-700 hover:underline"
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
          <span
            className="whitespace-nowrap tabular-nums text-ink-muted"
            title={formatShortDate(row.original.createdAt, lang)}
          >
            {formatCompactDate(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: 'customer',
        header: t('admin.orders.columns.customer'),
        cell: ({ row }) => (
          <div className="min-w-[112px]">
            <p className="max-w-[180px] truncate font-semibold text-ink" title={row.original.customer.name}>
              {row.original.customer.name}
            </p>
            <p className="font-mono text-caption text-ink-muted">
              {formatPhone(row.original.customer.phone)}
            </p>
          </div>
        ),
      },
      {
        id: 'items',
        header: t('admin.orders.columns.items'),
        meta: { align: 'left' },
        cell: ({ row }) => {
          const orderItems = row.original.items;
          const totalQty = orderItems.reduce((sum, i) => sum + i.qty, 0);
          return (
            <span className="whitespace-nowrap font-sans font-semibold tabular-nums text-ink">
              {t('admin.orders.itemsCount', { count: totalQty })}
            </span>
          );
        },
      },
      {
        id: 'total',
        header: t('admin.orders.columns.total'),
        meta: { sortKey: 'total', align: 'right' },
        cell: ({ row }) => (
          <span className="font-sans font-bold tabular-nums whitespace-nowrap text-ink">
            {formatAmd(row.original.total)}
          </span>
        ),
      },
      {
        id: 'payment',
        header: t('admin.orders.columns.payment'),
        cell: ({ row }) => {
          const pm = PAYMENT_METHODS.find((m) => m.id === row.original.payment);
          const ps = PAYMENT_STATUSES[row.original.paymentStatus ?? 'unpaid'];
          return (
            <div className="flex flex-col items-start gap-1">
              <StatusPill
                tone={getPaymentStatusTone(row.original.paymentStatus)}
                className="text-micro"
              >
                {getLocalized(ps.label, lang)}
              </StatusPill>
              <span className="text-caption whitespace-nowrap text-ink-muted">
                {pm ? getLocalized(pm.label, lang) : row.original.payment}
              </span>
            </div>
          );
        },
      },
      {
        id: 'promise',
        header: t('delivery.order.promisedTitle'),
        cell: ({ row }) => {
          const order = row.original;
          if (!order.promisedMaxDate) {
            return <span className="text-caption text-ink-muted">—</span>;
          }
          const isLate = isPromiseOverdue(order, new Date(), storeSettings);
          const atRisk = !isLate && isPromiseAtRisk(order, 2, new Date(), storeSettings);
          return (
            <div className="flex flex-col items-start gap-1 whitespace-nowrap">
              <span className="text-caption font-medium text-ink tabular-nums">
                {formatDeliveryDate(order.promisedMinDate ?? order.promisedMaxDate, lang)}
                {order.promisedMinDate && order.promisedMinDate !== order.promisedMaxDate
                  ? ` – ${formatDeliveryDate(order.promisedMaxDate, lang)}`
                  : ''}
              </span>
              {isLate && (
                <StatusPill tone="danger" className="text-micro">
                  {t('delivery.order.late')}
                </StatusPill>
              )}
              {atRisk && (
                <StatusPill tone="warning" className="text-micro">
                  {t('delivery.order.atRisk')}
                </StatusPill>
              )}
            </div>
          );
        },
      },
      {
        id: 'status',
        header: t('admin.orders.columns.fulfillment'),
        cell: ({ row }) => {
          const nextStatus = (ORDER_TRANSITIONS[row.original.status] ?? [])[0];
          return (
            <div className="flex flex-col items-start gap-1">
              <StatusDropdown
                status={row.original.status}
                onSelect={(nextStatus) =>
                  setStatusChangeTarget({ order: row.original, nextStatus })
                }
              />
              {nextStatus && (
                <span className="text-micro whitespace-nowrap text-ink-muted">
                  {t('admin.orders.nextStep', { status: t(`order.status.${nextStatus}`) })}
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: t('admin.orders.columns.actions'),
        meta: { align: 'right' },
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="[@media(pointer:coarse)]:size-11"
              onClick={() => setQuickViewOrder(row.original)}
              aria-label={t('admin.perfection.quickView')}
              title={t('admin.perfection.quickView')}
            >
              <Eye className="size-4 text-lime-700" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="[@media(pointer:coarse)]:size-11"
              onClick={() => navigate(`/admin/orders/${row.original.id}`)}
              aria-label={t('admin.common.view')}
            >
              <FileText className="size-4" />
            </Button>
          </div>
        ),
      },
    ],
    [lang, t, navigate, storeSettings],
  );

  const activeFiltersCount = [
    qParam,
    statusParam,
    paymentParam,
    paymentStatusParam,
    fromParam,
    toParam,
    lateParam ? '1' : '',
    atRiskParam ? '1' : '',
  ].filter(Boolean).length;

  const activeFilterChips: AdminFilterChip[] = [];
  if (qParam) {
    activeFilterChips.push({
      key: 'q',
      label: qParam,
      onRemove: () => {
        setSearchInput('');
        updateParam('q', '');
      },
    });
  }
  if (statusParam && ORDER_STATUSES[statusParam as OrderStatus]) {
    activeFilterChips.push({
      key: 'status',
      label: `${t('admin.orders.columns.fulfillment')}: ${getLocalized(ORDER_STATUSES[statusParam as OrderStatus].label, lang)}`,
      onRemove: () => updateParam('status', ''),
    });
  }
  if (paymentParam) {
    const method = PAYMENT_METHODS.find((m) => m.id === paymentParam);
    activeFilterChips.push({
      key: 'payment',
      label: `${t('adminExtra.paymentFilter')}: ${method ? getLocalized(method.label, lang) : paymentParam}`,
      onRemove: () => updateParam('payment', ''),
    });
  }
  if (paymentStatusParam) {
    const paymentStatus = PAYMENT_STATUSES[paymentStatusParam as PaymentStatus];
    activeFilterChips.push({
      key: 'paymentStatus',
      label: `${t('adminExtra.paymentStatusFilter')}: ${paymentStatus ? getLocalized(paymentStatus.label, lang) : paymentStatusParam}`,
      onRemove: () => updateParam('paymentStatus', ''),
    });
  }
  if (fromParam) {
    activeFilterChips.push({
      key: 'from',
      label: `${t('admin.orders.fromDate')}: ${fromParam}`,
      onRemove: () => updateParam('from', ''),
    });
  }
  if (toParam) {
    activeFilterChips.push({
      key: 'to',
      label: `${t('admin.orders.toDate')}: ${toParam}`,
      onRemove: () => updateParam('to', ''),
    });
  }
  if (lateParam) {
    activeFilterChips.push({
      key: 'late',
      label: t('delivery.order.lateFilter'),
      onRemove: () => updateParam('late', ''),
    });
  }
  if (atRiskParam) {
    activeFilterChips.push({
      key: 'atRisk',
      label: t('delivery.order.atRiskOnly'),
      onRemove: () => updateParam('atRisk', ''),
    });
  }

  if (ordersQuery.isError) {
    return <ErrorState onRetry={() => void ordersQuery.refetch()} />;
  }

  return (
    <AdminPage
      title={t('admin.orders.title')}
      subtitle={t('admin.orders.subtitle')}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void handleExportCsv()}
          >
            <Download className="size-4" />
            <span>{t('admin.orders.exportCsv')}</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={toggleDensity}
            title={t('admin.perfection.densityLabel')}
          >
            <Rows3 className="size-4" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">
              {density === 'compact'
                ? t('admin.perfection.densityCompact')
                : t('admin.perfection.densityComfortable')}
            </span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button type="button" variant="secondary" size="sm" />
              }
            >
              <Columns3 className="size-4" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">
                {t('admin.perfection.columnsVisibility')}
              </span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {/* BUG-012: a Base UI GroupLabel must sit inside Menu.Group or the
                  MenuGroupContext is missing and the whole page crashes. */}
              <DropdownMenuGroup>
                <DropdownMenuLabel>
                  {t('admin.perfection.columnsVisibility')}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={columnVisibility.createdAt !== false}
                  onCheckedChange={(checked) =>
                    setColumnVisibility((prev) => ({
                      ...prev,
                      createdAt: Boolean(checked),
                    }))
                  }
                >
                  {t('admin.orders.columns.date')}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={columnVisibility.items !== false}
                  onCheckedChange={(checked) =>
                    setColumnVisibility((prev) => ({
                      ...prev,
                      items: Boolean(checked),
                    }))
                  }
                >
                  {t('admin.orders.columns.items')}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={columnVisibility.payment !== false}
                  onCheckedChange={(checked) =>
                    setColumnVisibility((prev) => ({
                      ...prev,
                      payment: Boolean(checked),
                    }))
                  }
                >
                  {t('admin.orders.columns.payment')}
                </DropdownMenuCheckboxItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      }
    >
      <div className="space-y-5">
        <div role="group" aria-label={t('admin.orders.columns.status')} className="flex flex-wrap items-center gap-2 rounded-card border border-border-subtle bg-surface p-2">
          {(['', ...ALL_STATUSES] as const).map((st) => {
            const active = statusParam === st;
            const label =
              st === ''
                ? t('admin.common.all')
                : getLocalized(ORDER_STATUSES[st].label, lang);
            const count = st === '' ? statusCounts.all : statusCounts[st];
            return (
              <button
                key={st || 'all'}
                type="button"
                onClick={() => updateParam('status', st)}
                aria-pressed={active}
                className={cn(
                  'relative flex min-h-10 shrink-0 items-center gap-2 rounded-control px-4 py-2 text-small font-medium transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) whitespace-nowrap active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 [@media(pointer:coarse)]:min-h-11',
                  active
                    ? 'font-semibold text-lime-700'
                    : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
                )}
              >
                {active && (
                  <SelectionIndicator
                    layoutId="admin-orders-status-pill"
                    className="absolute inset-0 rounded-control bg-lime-50"
                  />
                )}
                <span className="relative z-10">{label}</span>
                <span
                  className={cn(
                    'relative z-10 rounded-full px-2 py-1 font-sans text-micro font-semibold leading-none tabular-nums',
                    active
                      ? 'bg-lime-400 text-graphite-900'
                      : 'bg-surface-muted text-ink-muted',
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <SavedViews
          scope="orders"
          currentQuery={searchParams.toString()}
          onApply={applySavedView}
        />

        <AdminFilters
          activeCount={activeFiltersCount}
          activeFilters={activeFilterChips}
          onReset={resetFilters}
          search={
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t('admin.orders.searchPlaceholder')}
                aria-label={t('admin.orders.searchPlaceholder')}
                className="h-11 pl-9 sm:h-10"
              />
            </div>
          }
          filters={
            <>
              <select
                value={statusParam}
                onChange={(e) => updateParam('status', e.target.value)}
                aria-label={t('admin.orders.columns.status')}
                className="h-11 w-full max-w-full rounded-control border border-border-strong bg-surface px-3 text-base text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 sm:h-10 sm:w-auto sm:text-small"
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

              <select
                value={paymentParam}
                onChange={(e) => updateParam('payment', e.target.value)}
                aria-label={t('adminExtra.paymentFilter')}
                className="h-11 w-full max-w-full rounded-control border border-border-strong bg-surface px-3 text-base text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 sm:h-10 sm:w-auto sm:text-small"
              >
                <option value="">
                  {t('adminExtra.paymentFilter')}: {t('admin.common.all')}
                </option>
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm.id} value={pm.id}>
                    {getLocalized(pm.label, lang)}
                  </option>
                ))}
              </select>

              <select
                value={paymentStatusParam}
                onChange={(e) => updateParam('paymentStatus', e.target.value)}
                aria-label={t('adminExtra.paymentStatusFilter')}
                className="h-11 w-full max-w-full rounded-control border border-border-strong bg-surface px-3 text-base text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 sm:h-10 sm:w-auto sm:text-small"
              >
                <option value="">
                  {t('adminExtra.paymentStatusFilter')}: {t('admin.common.all')}
                </option>
                {(['unpaid', 'paid', 'refunded'] as PaymentStatus[]).map((ps) => (
                  <option key={ps} value={ps}>
                    {getLocalized(PAYMENT_STATUSES[ps].label, lang)}
                  </option>
                ))}
              </select>

              <Input
                type="date"
                value={fromParam}
                onChange={(e) => updateParam('from', e.target.value)}
                aria-label={t('admin.orders.fromDate')}
                title={t('admin.orders.fromDate')}
                className="h-11 w-full sm:h-10 sm:w-40"
              />

              <Input
                type="date"
                value={toParam}
                onChange={(e) => updateParam('to', e.target.value)}
                aria-label={t('admin.orders.toDate')}
                title={t('admin.orders.toDate')}
                className="h-11 w-full sm:h-10 sm:w-40"
              />

              <label className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-control border border-border-strong bg-surface px-3 text-small text-ink sm:h-10">
                <input
                  type="checkbox"
                  checked={lateParam}
                  onChange={(e) => updateParam('late', e.target.checked ? '1' : '')}
                  className="size-4 accent-lime-700"
                  data-testid="orders-filter-late"
                />
                <span>{t('delivery.order.lateFilter')}</span>
              </label>

              <label className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-control border border-border-strong bg-surface px-3 text-small text-ink sm:h-10">
                <input
                  type="checkbox"
                  checked={atRiskParam}
                  onChange={(e) => updateParam('atRisk', e.target.checked ? '1' : '')}
                  className="size-4 accent-lime-700"
                  data-testid="orders-filter-at-risk"
                />
                <span>{t('delivery.order.atRiskOnly')}</span>
              </label>
            </>
          }
        />

        <PresenceFade show={pendingNewOrders > 0} itemKey="orders-realtime-banner">
          <div
            role="status"
            data-testid="new-orders-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-lime-200 bg-lime-50 px-4 py-3 text-small text-lime-800 shadow-1"
          >
            <span className="font-medium">
              {t('admin.realtime.newOrdersBanner', { count: pendingNewOrders })}
            </span>
            <Button
              type="button"
              size="sm"
              data-testid="show-new-orders-btn"
              onClick={handleShowNewOrders}
            >
              {t('admin.realtime.showNewOrders')}
            </Button>
          </div>
        </PresenceFade>

        <AdminTable
          data={ordersQuery.data?.items ?? []}
          columns={columns}
          getRowId={(r) => r.id}
          isLoading={ordersQuery.isLoading}
          isFetching={ordersQuery.isFetching}
          rowSelection={rowSelection}
          onRowSelectionChange={setRowSelection}
          columnVisibility={columnVisibility}
          onColumnVisibilityChange={setColumnVisibility}
          density={density}
          sort={parseOrderSort(sortParam)}
          onSortChange={(next) => updateParam('sort', toOrderSort(next), false)}
          onRowClick={(order) => setQuickViewOrder(order)}
          renderSubRow={(order) => (
            <div className="flex flex-wrap items-center justify-between gap-4 text-caption">
              <div className="flex flex-wrap items-center gap-3 text-ink-secondary">
                {order.items.slice(0, 4).map((item, idx) => (
                  <span key={`${item.productId}-${idx}`} className="inline-flex items-center gap-1 rounded-control bg-surface px-2.5 py-1 border border-border-subtle">
                    <span className="font-medium text-ink">{getLocalized(item.name, lang)}</span>
                    <span className="text-ink-muted">×{item.qty}</span>
                  </span>
                ))}
                {order.items.length > 4 && (
                  <span className="text-ink-muted">+{order.items.length - 4}</span>
                )}
              </div>
              <Link
                to={`/admin/orders/${order.id}`}
                className="font-semibold text-lime-700 hover:underline"
              >
                {t('admin.perfection.fullDetail')} →
              </Link>
            </div>
          )}
          renderMobileCard={(order, { isSelected, onToggleSelect }) => {
            const totalQty = order.items.reduce((sum, i) => sum + i.qty, 0);
            const pm = PAYMENT_METHODS.find((m) => m.id === order.payment);
            const ps = PAYMENT_STATUSES[order.paymentStatus ?? 'unpaid'];
            return (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    {onToggleSelect && (
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={() => onToggleSelect()}
                        aria-label={order.id}
                      />
                    )}
                    <div>
                      <button
                        type="button"
                        onClick={() => setQuickViewOrder(order)}
                        className="inline-flex min-h-11 items-center font-mono text-small font-bold text-lime-700 hover:underline sm:min-h-9"
                      >
                        {order.id}
                      </button>
                      <p className="text-caption text-ink-muted">
                        {formatShortDate(order.createdAt, lang)}
                      </p>
                    </div>
                  </div>
                  <StatusBadge status={order.status} dot />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-small">
                  <div>
                    <p className="font-semibold text-ink">{order.customer.name}</p>
                    <p className="font-mono text-caption text-ink-muted">
                      {formatPhone(order.customer.phone)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-sans font-bold tabular-nums text-ink">
                      {formatAmd(order.total)}
                    </p>
                    <p className="text-caption text-ink-muted">
                      {t('admin.orders.itemsCount', { count: totalQty })}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-2">
                  <span className="text-caption font-medium text-ink">
                    {pm ? getLocalized(pm.label, lang) : order.payment}
                  </span>
                  <StatusPill
                    tone={getPaymentStatusTone(order.paymentStatus)}
                    className="text-micro"
                  >
                    {getLocalized(ps.label, lang)}
                  </StatusPill>
                </div>
              </div>
            );
          }}
          emptyState={
            <EmptyStateAdmin
              title={t('admin.orders.empty')}
              description={t('admin.orders.emptyDesc')}
              action={
                activeFiltersCount > 0 ? (
                  <Button variant="secondary" size="sm" onClick={resetFilters}>
                    {t('admin.common.reset')}
                  </Button>
                ) : undefined
              }
            />
          }
          pagination={
            ordersQuery.data
              ? {
                  page: ordersQuery.data.page,
                  pageSize: ordersQuery.data.pageSize,
                  total: ordersQuery.data.total,
                  totalPages: ordersQuery.data.totalPages,
                  pageSizeOptions: [20, 50, 100],
                  onPageChange: (p) => updateParam('page', String(p), false),
                  onPageSizeChange: (ps) => {
                    const next = new URLSearchParams(searchParams);
                    next.set('pageSize', String(ps));
                    next.set('page', '1');
                    setSearchParams(next);
                  },
                }
              : undefined
          }
        />

        <AnimatePresence initial={false}>
          {selectedIds.length > 0 && (
            <motion.div
              key="orders-bulk-toolbar"
              variants={bulkVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              aria-live="polite"
              className={cn(
                'safe-bottom-bar sticky bottom-0 z-20 flex max-h-[45dvh] flex-wrap items-center justify-between gap-3 overflow-y-auto overscroll-contain rounded-card border border-lime-200 bg-surface px-4 py-3 text-ink shadow-2 sm:bottom-3',
                keyboardOpen && 'hidden sm:flex',
              )}
            >
              <span className="inline-flex items-center gap-2 text-small font-semibold text-ink">
                <Badge variant="status" className="tabular-nums">
                  {selectedIds.length}
                </Badge>
                <span>{t('admin.common.selected', { count: selectedIds.length })}</span>
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={bulkStatus}
                  onChange={(e) => setBulkStatus(e.target.value as OrderStatus)}
                  aria-label={t('admin.orders.bulkStatus')}
                  className="h-11 rounded-control border border-border-strong bg-surface px-3 text-base text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 sm:h-9 sm:text-small"
                >
                  {(['confirmed', 'packed', 'shipped', 'delivered', 'cancelled'] as OrderStatus[]).map(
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
                  variant="default"
                  onClick={() => setBulkConfirmOpen(true)}
                >
                  {t('admin.common.apply')}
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
            </motion.div>
          )}
        </AnimatePresence>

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
          onOpenChange={(next) => { setBulkConfirmOpen(next); if (!next) setBulkCancelReason(''); }}
          title={t('admin.orders.bulkConfirmTitle')}
          description={t('admin.orders.bulkConfirmDesc', {
            count: selectedIds.length,
            status: getLocalized(ORDER_STATUSES[bulkStatus].label, lang),
          })}
          variant={bulkStatus === 'cancelled' ? 'destructive' : 'default'}
          loading={bulkUpdateMutation.isPending}
          onConfirm={() => void handleConfirmBulkStatus()}
        >
          {bulkStatus === 'cancelled' && (
            <label className="block text-caption font-medium text-ink-muted">
              {t('admin.orders.detail.cancelReasonLabel')}
              <Textarea
                value={bulkCancelReason}
                onChange={(e) => setBulkCancelReason(e.target.value)}
                placeholder={t('admin.orders.detail.cancelReasonPlaceholder')}
                rows={3}
                className="mt-1"
                disabled={bulkUpdateMutation.isPending}
              />
            </label>
          )}
        </ConfirmDialog>

        <Sheet
          open={Boolean(quickViewOrder)}
          onOpenChange={(open) => {
            if (!open) setQuickViewOrder(null);
          }}
        >
          <SheetContent side="right" className="lumex-admin-surface data-[side=right]:sm:max-w-lg">
            {quickViewOrder && (
              <>
                <SheetHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <SheetTitle className="font-mono text-h4">
                      {quickViewOrder.id}
                    </SheetTitle>
                    <StatusBadge status={quickViewOrder.status} />
                  </div>
                  <p className="text-caption text-ink-muted">
                    {formatShortDate(quickViewOrder.createdAt, lang)}
                  </p>
                </SheetHeader>

                <SheetBody className="pt-1">
                <div className="space-y-4 text-small">
                  <div className="rounded-control border border-border-subtle bg-surface-muted p-3 space-y-1">
                    <p className="font-semibold text-ink">{quickViewOrder.customer.name}</p>
                    <p className="font-mono text-caption text-ink-muted">{quickViewOrder.customer.phone}</p>
                    {quickViewOrder.customer.email && (
                      <a href={`mailto:${quickViewOrder.customer.email}`} className="inline-flex min-h-11 items-center break-all text-caption text-lime-700 hover:underline">{quickViewOrder.customer.email}</a>
                    )}
                  </div>

                  <div className="space-y-2">
                    <p className="font-semibold text-ink">{t('admin.orders.detail.itemsTitle')}</p>
                    <div className="divide-y divide-border-subtle rounded-control border border-border-subtle bg-surface p-3">
                      {quickViewOrder.items.map((it, i) => (
                        <div key={i} className="flex flex-wrap items-start justify-between gap-2 py-3 text-small">
                          <span className="min-w-0 flex-1 basis-40 break-words">
                            {getLocalized(it.name, lang)} x{it.qty}
                          </span>
                          <span className="font-sans font-semibold tabular-nums">
                            {formatAmd(it.price * it.qty)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex justify-between font-bold text-ink border-t border-border-subtle pt-3">
                    <span>{t('checkout.summary.total')}</span>
                    <span className="font-sans tabular-nums">{formatAmd(quickViewOrder.total)}</span>
                  </div>

                  </div>
                </SheetBody>
                <SheetFooter className="flex-row flex-wrap items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    nativeButton={false}
                    render={<Link to={`/admin/orders/${quickViewOrder.id}`} />}
                  >
                    <span>{t('admin.perfection.fullDetail')}</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    nativeButton={false}
                    render={<Link to={`/invoice/${quickViewOrder.id}`} />}
                  >
                    <FileText className="size-4" />
                    <span>{t('adminExtra.printInvoice')}</span>
                  </Button>
                </SheetFooter>
              </>
            )}
          </SheetContent>
        </Sheet>
      </div>
    </AdminPage>
  );
}
