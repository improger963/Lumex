import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowLeft, CheckCircle2, FileText, Phone, Printer, RotateCcw, Users, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPage } from '../../components/admin/AdminPage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { ConflictDialog, isVersionConflictError } from '../../components/admin/ConflictDialog';
import { StatusBadge } from '../../components/admin/StatusBadge';
import { getPaymentStatusTone, StatusPill } from '../../components/admin/StatusPill';
import { ErrorState } from '../../components/common/ErrorState';
import { LumexImage } from '../../components/common/LumexImage';
import { SparkSpinner } from '../../components/common/SparkSpinner';
import { OrderPromiseCard } from '../../components/admin/OrderPromiseCard';
import { OrderTimeline } from '../../components/order/OrderTimeline';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { Textarea } from '../../components/ui/textarea';
import {
  useAdminCancelOrder,
  useAdminOrder,
  useAdminProducts,
  useAdminUpdateOrderNote,
  useAdminUpdateOrderPaymentStatus,
  useAdminUpdateOrderStatus,
  useStoreSettings,
} from '../../features/admin';
import { useAdminPresence } from '../../hooks/admin/useAdminPresence';
import {
  ORDER_STATUSES,
  ORDER_TRANSITIONS,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  REGIONS,
  SHIPPING_METHODS,
} from '../../lib/constants';
import { computeOrderProfit, resolveFinanceSettings } from '../../lib/finance';
import { formatAmd, formatPhone, formatShortDate, getLocalized } from '../../lib/utils';
import { ApiError, type Locale, type OrderStatus, type PaymentStatus, type Product } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { ProfitPill } from './finance/shared';
import { canViewCostPrice } from '../../lib/permissions';
import { useAuthStore } from '../../store/authStore';

export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const canSeeCost = canViewCostPrice(useAuthStore((s) => s.role));

  const orderQuery = useAdminOrder(id ?? '');
  const productsQuery = useAdminProducts({ page: 1, pageSize: 1000 });
  const settingsQuery = useStoreSettings();
  const updateStatusMutation = useAdminUpdateOrderStatus();
  const updatePaymentStatusMutation = useAdminUpdateOrderPaymentStatus();
  const updateNoteMutation = useAdminUpdateOrderNote();
  const cancelOrderMutation = useAdminCancelOrder();

  const [selectedStatus, setSelectedStatus] = useState<OrderStatus | ''>('');
  const [noteInput, setNoteInput] = useState('');
  const [noteSavedAt, setNoteSavedAt] = useState<string | null>(null);
  const [statusConfirmOpen, setStatusConfirmOpen] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [conflictOpen, setConflictOpen] = useState(false);

  const isLocalEditing = Boolean(
    statusConfirmOpen ||
      cancelConfirmOpen ||
      (orderQuery.data && noteInput !== (orderQuery.data.note ?? '')),
  );
  const { viewers, editingPeers } = useAdminPresence(
    'order',
    orderQuery.data?.id,
    isLocalEditing,
  );

  const productMap = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of productsQuery.data?.items ?? []) {
      map.set(p.id, p);
    }
    return map;
  }, [productsQuery.data]);

  useEffect(() => {
    if (orderQuery.data) {
      setNoteInput(orderQuery.data.note ?? '');
      const allowed = ORDER_TRANSITIONS[orderQuery.data.status] ?? [];
      setSelectedStatus(allowed[0] ?? '');
    }
  }, [orderQuery.data]);

  if (orderQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64 rounded-control" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[2fr_1fr]">
          <Skeleton className="h-80 rounded-card" />
          <Skeleton className="h-80 rounded-card" />
        </div>
      </div>
    );
  }

  if (orderQuery.isError || !orderQuery.data) {
    return <ErrorState onRetry={() => void orderQuery.refetch()} />;
  }

  const order = orderQuery.data;
  const allowedNext = ORDER_TRANSITIONS[order.status] ?? [];
  const nextPrimaryStatus = allowedNext.find((st) => st !== 'cancelled') ?? null;
  const regions = settingsQuery.data?.regions ?? REGIONS;
  const regionObj = regions.find((r) => r.id === order.shipping.region);
  const regionLabel = regionObj
    ? getLocalized(regionObj.name, lang)
    : order.shipping.region;

  const paymentMethodMeta = PAYMENT_METHODS.find((m) => m.id === order.payment);
  const paymentMethodLabel = paymentMethodMeta
    ? getLocalized(paymentMethodMeta.label, lang)
    : order.payment;
  const paymentStatusMeta = PAYMENT_STATUSES[order.paymentStatus ?? 'unpaid'];
  const shippingMethodMeta = SHIPPING_METHODS.find(
    (m) => m.id === order.shipping.method,
  );
  const shippingMethodLabel = shippingMethodMeta
    ? getLocalized(shippingMethodMeta.label, lang)
    : order.shipping.method === 'pickup'
      ? t('checkout.delivery.pickup')
      : t('checkout.delivery.courier');

  // Snapshot-first: the frozen finance snapshot is authoritative, so historical
  // orders keep their original costs even after prices or cost inputs change.
  const orderProfit = canSeeCost && order.finance
    ? computeOrderProfit(order, productMap, resolveFinanceSettings(settingsQuery.data))
    : null;

  const handleApplyStatus = async (bypassVersion = false) => {
    if (!selectedStatus) return;
    try {
      await updateStatusMutation.mutateAsync({
        id: order.id,
        status: selectedStatus,
        expectedVersion: bypassVersion ? undefined : order.version,
      });
      toast.success(t('admin.orders.statusUpdatedToast'));
      setStatusConfirmOpen(false);
    } catch (err) {
      if (isVersionConflictError(err)) {
        setConflictOpen(true);
        return;
      }
      toast.error(
        err instanceof ApiError && err.code === 'INVALID_STATUS_TRANSITION'
          ? t('admin.orders.invalidTransition')
          : t('common.error'),
      );
    }
  };

  const handlePaymentStatusChange = async (paymentStatus: PaymentStatus, bypassVersion = false) => {
    try {
      await updatePaymentStatusMutation.mutateAsync({
        id: order.id,
        paymentStatus,
        expectedVersion: bypassVersion ? undefined : order.version,
      });
      toast.success(t('adminExtra.paymentUpdatedToast'));
    } catch (err) {
      if (isVersionConflictError(err)) {
        setConflictOpen(true);
        return;
      }
      toast.error(t('common.error'));
    }
  };

  const handleSaveNote = async (bypassVersion = false) => {
    try {
      await updateNoteMutation.mutateAsync({
        id: order.id,
        note: noteInput,
        expectedVersion: bypassVersion ? undefined : order.version,
      });
      setNoteSavedAt(formatShortDate(new Date().toISOString(), lang));
      toast.success(t('admin.orders.detail.noteSavedToast'));
    } catch (err) {
      if (isVersionConflictError(err)) {
        setConflictOpen(true);
        return;
      }
      toast.error(t('common.error'));
    }
  };

  const handleCancelOrder = async () => {
    try {
      await cancelOrderMutation.mutateAsync(order.id);
      toast.success(t('admin.orders.detail.cancelledToast'));
      setCancelConfirmOpen(false);
    } catch (err) {
      toast.error(
        err instanceof ApiError && err.code === 'INVALID_STATUS_TRANSITION'
          ? t('admin.orders.invalidTransition')
          : t('common.error'),
      );
    }
  };

  return (
    <AdminPage
      title={order.id}
      subtitle={formatShortDate(order.createdAt, lang)}
      actions={
        <div className="no-print flex flex-wrap items-center gap-2">
          <StatusBadge status={order.status} dot />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            nativeButton={false}
            render={<Link to="/admin/orders" />}
          >
            <ArrowLeft className="size-4" />
            <span>{t('admin.orders.title')}</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            nativeButton={false}
            render={<Link to={`/invoice/${order.id}`} />}
          >
            <FileText className="size-4" />
            <span>{t('adminExtra.printInvoice')}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => window.print()}
          >
            <Printer className="size-4" />
            <span>{t('admin.orders.detail.print')}</span>
          </Button>
          {nextPrimaryStatus && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setSelectedStatus(nextPrimaryStatus);
                setStatusConfirmOpen(true);
              }}
            >
              {getLocalized(ORDER_STATUSES[nextPrimaryStatus].label, lang)}
            </Button>
          )}
        </div>
      }
    >
      <div className="min-w-0 space-y-5">
        {viewers.length > 0 && (
          <div className="space-y-2">
            <div
              data-testid="presence-viewers"
              className="flex flex-wrap items-center gap-2 text-caption text-ink-muted"
            >
              <Users className="size-3.5 text-emerald-800" aria-hidden="true" />
              <span>{t('admin.realtime.activeViewers')}:</span>
              {viewers.map((peer) => (
                <Badge
                  key={`${peer.userId}-${peer.tabId ?? 'tab'}`}
                  variant={peer.editing ? 'warning' : 'secondary'}
                  className="text-micro"
                >
                  {peer.userName}
                </Badge>
              ))}
            </div>
            {editingPeers.length > 0 && (
              <div
                role="status"
                data-testid="presence-editing-warning"
                className="flex items-center gap-2 rounded-control border border-status-warning/40 bg-status-warning/10 px-4 py-2 text-small font-medium text-ink"
              >
                <AlertTriangle className="size-4 shrink-0 text-status-warning" aria-hidden="true" />
                <span>
                  {t('admin.realtime.editingLockWarning', {
                    name: editingPeers.map((p) => p.userName).join(', '),
                  })}
                </span>
              </div>
            )}
          </div>
        )}
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-5">
            <Card className="rounded-card border-border-subtle bg-surface shadow-1">
              <CardHeader className="border-b border-border-subtle pb-4">
                <CardTitle>
                  {t('admin.orders.detail.itemsTitle')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-5">
                <div className="overflow-x-auto overscroll-contain" role="region" aria-label={t('admin.orders.detail.itemsTitle')} tabIndex={0}>
                  <table className="min-w-[520px] w-full border-collapse text-left text-small">
                    <thead className="border-b border-border-subtle bg-surface-muted/80 text-micro font-semibold tracking-wider uppercase text-ink-muted">
                      <tr>
                        <th scope="col" className="px-3 py-3">
                          {t('admin.orders.itemCodeLabel')}
                        </th>
                        <th scope="col" className="px-3 py-3">{t('admin.products.columns.product')}</th>
                        <th scope="col" className="px-3 py-3 text-center">{t('admin.orders.columns.items')}</th>
                        <th scope="col" className="px-3 py-3 text-right">{t('admin.products.columns.price')}</th>
                        <th scope="col" className="px-3 py-3 text-right">{t('admin.orders.columns.total')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {order.items.map((item) => {
                        const prod = productMap.get(item.productId);
                        return (
                          <tr key={`${item.productId}-${item.variantId ?? 'base'}`}>
                            <td className="px-3 py-3 font-mono text-caption font-medium text-ink tabular-nums whitespace-nowrap">
                              {prod?.internalCode ? `#${prod.internalCode}` : '—'}
                            </td>
                            <td className="px-3 py-3">
                              <div className="flex items-center gap-3">
                                <div className="size-12 shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface-muted p-1">
                                  <LumexImage
                                    src={prod?.images[0] ?? ''}
                                    alt={getLocalized(item.name, lang)}
                                    fit="contain"
                                    sizes="48px"
                                    className="size-full"
                                  />
                                </div>
                                <div className="min-w-0">
                                  <p className="font-semibold text-ink">
                                    {getLocalized(item.name, lang)}
                                  </p>
                                  {item.variantLabel && (
                                    <p className="text-caption font-medium text-emerald-800">
                                      {getLocalized(item.variantLabel, lang)}
                                    </p>
                                  )}
                                  {(prod?.internalCode || prod?.sku) && (
                                    <p className="font-mono text-caption text-ink-muted">
                                      {[
                                        prod.internalCode ? `#${prod.internalCode}` : null,
                                        prod.sku ?? null,
                                      ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                    </p>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-3 text-center font-sans font-medium tabular-nums">
                              {item.qty}
                            </td>
                            <td className="px-3 py-3 text-right font-sans tabular-nums">
                              {formatAmd(item.price)}
                            </td>
                            <td className="px-3 py-3 text-right font-sans font-bold tabular-nums">
                              {formatAmd(item.price * item.qty)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="space-y-2 border-t border-border-subtle pt-4 text-small">
                  <div className="flex justify-between">
                    <span className="text-ink-muted">{t('checkout.summary.subtotal')}</span>
                    <span className="font-sans tabular-nums">{formatAmd(order.subtotal)}</span>
                  </div>
                  {order.discount > 0 && (
                    <div className="flex items-center justify-between text-emerald-800">
                      <span className="flex items-center gap-2">
                        <span>{t('checkout.summary.discount')}</span>
                        {order.couponCode && (
                          <Badge
                            variant="default"
                            className="font-mono text-caption"
                          >
                            {order.couponCode}
                          </Badge>
                        )}
                      </span>
                      <span className="font-sans font-semibold tabular-nums">
                        -{formatAmd(order.discount)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-ink-muted">{t('checkout.summary.shipping')}</span>
                    <span className="font-sans tabular-nums">
                      {order.shipping.cost === 0
                        ? t('checkout.summary.free')
                        : formatAmd(order.shipping.cost)}
                    </span>
                  </div>
                  {typeof order.vatAmount === 'number' && order.vatAmount > 0 && (
                    <div className="flex justify-between text-caption text-ink-muted">
                      <span>
                        {t('checkoutExtra.invoiceVatNote', {
                          rate: order.vatRate ?? 20,
                        })}
                      </span>
                      <span className="font-sans tabular-nums">
                        {formatAmd(order.vatAmount)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-baseline justify-between border-t border-border-subtle pt-4">
                    <span className="text-small font-semibold text-ink-muted">{t('checkout.summary.total')}</span>
                    <span className="font-sans text-price-lg text-ink tabular-nums">{formatAmd(order.total)}</span>
                  </div>
                </div>
              </CardContent>
            </Card>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Card className="rounded-card border-border-subtle bg-surface shadow-1">
                <CardHeader className="border-b border-border-subtle pb-3">
                  <CardTitle>
                    {t('admin.orders.detail.customerTitle')}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 pt-4 text-small">
                  <p className="font-semibold text-ink">
                    {order.customer.name}
                  </p>
                  <a
                    href={`tel:${order.customer.phone}`}
                    className="inline-flex min-h-11 items-center gap-2 font-mono text-emerald-800 hover:underline sm:min-h-9"
                  >
                    <Phone className="size-4" aria-hidden="true" />
                    <span>{formatPhone(order.customer.phone)}</span>
                  </a>
                  {order.customer.email && (
                    <a href={`mailto:${order.customer.email}`} className="flex min-h-11 items-center break-all text-emerald-700 hover:underline">{order.customer.email}</a>
                  )}
                </CardContent>
              </Card>

              <Card className="rounded-card border-border-subtle bg-surface shadow-1">
                <CardHeader className="border-b border-border-subtle pb-3">
                  <CardTitle>
                    {t('admin.orders.detail.shippingTitle')} &amp;{' '}
                    {t('admin.orders.detail.paymentTitle')}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 pt-4 text-small">
                  <p className="font-semibold text-ink">{shippingMethodLabel}</p>
                  <p className="text-ink-muted">
                    {regionLabel}, {order.shipping.city}
                  </p>
                  <p className="break-words text-ink">{order.shipping.address}</p>
                  {order.shipping.eta && (
                    <p className="text-caption text-ink-muted">
                      {t('checkoutExtra.etaLabel')}:{' '}
                      {getLocalized(order.shipping.eta, lang)}
                    </p>
                  )}
                  {order.shipping.notes && (
                    <p className="text-caption text-ink-muted">
                      {order.shipping.notes}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2 pt-2">
                    <span className="text-caption font-medium text-ink-muted">
                      {paymentMethodLabel}
                    </span>
                    <StatusPill
                      tone={getPaymentStatusTone(order.paymentStatus)}
                      dot
                    >
                      {getLocalized(paymentStatusMeta.label, lang)}
                    </StatusPill>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>

          <div className="min-w-0 space-y-5">
            <OrderPromiseCard order={order} />

            {canSeeCost && <Card className="no-print">
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
                <CardTitle>{t('finance.orderCard.title')}</CardTitle>
                {orderProfit && <ProfitPill status={orderProfit.profitStatus} />}
              </CardHeader>
              <CardContent className="pt-4">
                {!orderProfit ? (
                  <p className="text-small text-ink-muted">{t('finance.orderCard.noSnapshot')}</p>
                ) : (
                  <dl className="space-y-2 text-small">
                    {[
                      {
                        label: t('finance.orderCard.goodsCost'),
                        value: orderProfit.cogs,
                        show: true,
                      },
                      {
                        label: t('finance.orderCard.shippingPaid'),
                        value: orderProfit.shippingCost,
                        show: true,
                      },
                      {
                        label: t('finance.orderCard.paymentFee'),
                        value: orderProfit.paymentFee,
                        show: true,
                      },
                      {
                        label: t('finance.orderCard.packaging'),
                        value: orderProfit.packagingCost,
                        show: true,
                      },
                      {
                        label: t('finance.orderCard.adCost'),
                        value: orderProfit.adCost,
                        show: true,
                      },
                      {
                        label: t('finance.orderCard.returns'),
                        value: orderProfit.returnsProvision,
                        show: orderProfit.returnsProvision > 0,
                      },
                      {
                        label: t('finance.orderCard.tax'),
                        value: orderProfit.taxAmount,
                        show: orderProfit.taxAmount > 0,
                      },
                      {
                        label: t('finance.orderCard.netRevenue'),
                        value: orderProfit.netRevenue,
                        show: true,
                      },
                    ]
                      .filter((row) => row.show)
                      .map((row) => (
                        <div key={row.label} className="flex items-center justify-between gap-3">
                          <dt className="text-ink-muted">{row.label}</dt>
                          <dd className="font-sans tabular-nums text-ink">{formatAmd(row.value)}</dd>
                        </div>
                      ))}
                    <div className="flex items-center justify-between gap-3 border-t border-border-subtle pt-2">
                      <dt className="font-semibold text-ink">
                        {t('finance.orderCard.contribution')}
                      </dt>
                      <dd
                        className={
                          orderProfit.contribution < 0
                            ? 'font-sans font-bold tabular-nums text-lumex-error-text'
                            : 'font-sans font-bold tabular-nums text-emerald-800'
                        }
                      >
                        {formatAmd(orderProfit.contribution)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-ink-muted">{t('finance.orderCard.margin')}</dt>
                      <dd className="font-sans tabular-nums text-ink">
                        {orderProfit.contributionPercent}%
                      </dd>
                    </div>
                    {orderProfit.costEstimated && (
                      <p className="rounded-control border border-status-warning/25 bg-status-warning/10 px-3 py-2 text-caption text-lumex-warning-text">
                        {t('finance.orderCard.estimated')}
                      </p>
                    )}
                  </dl>
                )}
              </CardContent>
            </Card>}

            <Card className="rounded-card border-border-subtle bg-surface shadow-1">
              <CardHeader className="border-b border-border-subtle pb-3">
                <CardTitle>
                  {t('account.order.timeline')}
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-4">
                <OrderTimeline
                  status={order.status}
                  note={order.note}
                  history={order.statusHistory}
                />
              </CardContent>
            </Card>

            <Card className="no-print rounded-card border-border-subtle bg-surface shadow-1">
              <CardHeader className="border-b border-border-subtle pb-3">
                <CardTitle>
                  {t('admin.orders.detail.statusSection')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-4">
                {allowedNext.length > 0 && (
                  <div className="space-y-2">
                    <label
                      htmlFor="order-status-select"
                      className="block text-caption font-semibold text-ink-muted"
                    >
                      {t('admin.orders.detail.changeStatus')}
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <select
                        id="order-status-select"
                        value={selectedStatus}
                        onChange={(e) =>
                          setSelectedStatus(e.target.value as OrderStatus)
                        }
                        className="h-11 min-w-0 flex-1 rounded-control border border-border-strong bg-surface px-3 text-base text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 sm:h-10 sm:text-small"
                      >
                        {allowedNext.map((st) => (
                          <option key={st} value={st}>
                            {getLocalized(ORDER_STATUSES[st].label, lang)}
                          </option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setStatusConfirmOpen(true)}
                        disabled={!selectedStatus}
                        className="h-11 sm:h-10"
                      >
                        {t('admin.orders.detail.applyStatus')}
                      </Button>
                    </div>
                  </div>
                )}

                <div className="space-y-2 border-t border-border-subtle pt-4">
                  <p className="text-caption font-semibold text-ink-muted">
                    {t('checkoutExtra.paymentStatusLabel')}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {order.paymentStatus !== 'paid' && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={updatePaymentStatusMutation.isPending}
                        onClick={() => void handlePaymentStatusChange('paid')}
                      >
                        <CheckCircle2 className="size-3.5 text-emerald-800" />
                        <span>{t('adminExtra.markPaid')}</span>
                      </Button>
                    )}
                    {order.paymentStatus !== 'refunded' && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={updatePaymentStatusMutation.isPending}
                        onClick={() => void handlePaymentStatusChange('refunded')}
                      >
                        <RotateCcw className="size-3.5 text-ink-muted" />
                        <span>{t('adminExtra.markRefunded')}</span>
                      </Button>
                    )}
                  </div>
                </div>

                <div className="space-y-2 border-t border-border-subtle pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="order-internal-note"
                      className="block text-caption font-semibold text-ink-muted"
                    >
                      {t('admin.orders.detail.internalNote')}
                    </label>
                    {noteSavedAt && (
                      <span className="text-micro font-medium text-emerald-800">
                        {t('admin.orders.detail.noteSavedAt', { date: noteSavedAt })}
                      </span>
                    )}
                  </div>
                  <Textarea
                    id="order-internal-note"
                    rows={3}
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleSaveNote()}
                    disabled={updateNoteMutation.isPending || noteInput === (order.note ?? '')}
                  >
                    {updateNoteMutation.isPending && <SparkSpinner size={14} />}
                    <span>{t('admin.orders.detail.saveNote')}</span>
                  </Button>
                </div>

                {order.status !== 'cancelled' && order.status !== 'delivered' && (
                  <div className="space-y-3 rounded-control border border-status-danger/20 bg-status-danger-soft p-3">
                    <p className="text-overline uppercase text-lumex-error-text">
                      {t('admin.orders.detail.dangerZone')}
                    </p>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      className="w-full"
                      onClick={() => setCancelConfirmOpen(true)}
                    >
                      <XCircle className="size-4" />
                      <span>{t('admin.orders.detail.cancelOrder')}</span>
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>

        <ConfirmDialog
          open={statusConfirmOpen}
          onOpenChange={setStatusConfirmOpen}
          title={t('admin.orders.statusChangeTitle')}
          description={
            selectedStatus
              ? t('admin.orders.statusChangeDesc', {
                  id: order.id,
                  status: getLocalized(ORDER_STATUSES[selectedStatus].label, lang),
                })
              : undefined
          }
          variant={selectedStatus === 'cancelled' ? 'destructive' : 'default'}
          loading={updateStatusMutation.isPending}
          onConfirm={() => void handleApplyStatus(false)}
        />

        <ConfirmDialog
          open={cancelConfirmOpen}
          onOpenChange={setCancelConfirmOpen}
          title={t('admin.orders.detail.cancelConfirmTitle')}
          description={t('admin.orders.detail.cancelConfirmDesc')}
          variant="destructive"
          confirmLabel={t('admin.orders.detail.cancelOrder')}
          loading={cancelOrderMutation.isPending}
          onConfirm={() => void handleCancelOrder()}
        />

        <ConflictDialog
          open={conflictOpen}
          onOpenChange={setConflictOpen}
          onReloadLatest={() => {
            void orderQuery.refetch();
          }}
          onOverwrite={() => {
            void handleApplyStatus(true);
          }}
        />
      </div>
    </AdminPage>
  );
}
