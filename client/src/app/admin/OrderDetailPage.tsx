import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowLeft, FileText, Phone, Printer, Users, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPage } from '../../components/admin/AdminPage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { ConflictDialog, isVersionConflictError } from '../../components/admin/ConflictDialog';
import { StatusBadge } from '../../components/admin/StatusBadge';
import { getPaymentStatusTone, StatusPill } from '../../components/admin/StatusPill';
import { ErrorState } from '../../components/common/ErrorState';
import { LumexImage } from '../../components/common/LumexImage';
import { InlineProgressTrack, PresenceFade } from '../../components/common/MotionPrimitives';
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
  useAdminUpdateOrderNote,
  useAdminUpdateOrderStatus,
  useBackendOrder,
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
import { formatAmd, formatPhone, formatShortDate, getLocalized } from '../../lib/utils';
import { ApiError, type Locale, type Order, type OrderStatus } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { OrderPaymentsPanel } from './order-detail/OrderPaymentsPanel';
import { OrderReturnsPanel } from './order-detail/OrderReturnsPanel';

/**
 * `returned` is a ReturnEngine outcome, not a status write: `ordersTransport` refuses
 * it (`TRANSITION_NOT_SUPPORTED`) rather than faking a transition the ledger knows
 * nothing about. Backend mode therefore never offers it as an actionable choice —
 * otherwise a delivered order shows a status picker whose only option must fail.
 */
function nextStatuses(status: OrderStatus): OrderStatus[] {
  const allowed = ORDER_TRANSITIONS[status] ?? [];
  // Returning an order is an RMA pipeline action, never a status write.
  return allowed.filter((st) => st !== 'returned');
}

export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;

  const orderQuery = useAdminOrder(id ?? '');
  // Raw projection alongside the normalized one: the `?orderId=` money filters cast
  // to int and the RMA payload is keyed on `order_items.id`, neither of which
  // survives normalizeOrder(). Its item rows are the frozen purchase snapshot.
  const backendOrder = useBackendOrder(id);
  const settingsQuery = useStoreSettings();
  const updateStatusMutation = useAdminUpdateOrderStatus();
  const updateNoteMutation = useAdminUpdateOrderNote();
  const cancelOrderMutation = useAdminCancelOrder();

  const [selectedStatus, setSelectedStatus] = useState<OrderStatus | ''>('');
  const [noteInput, setNoteInput] = useState('');
  const [noteSavedAt, setNoteSavedAt] = useState<string | null>(null);
  const [statusConfirmOpen, setStatusConfirmOpen] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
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

  // Frozen line snapshot (§1): the backend order rows carry the image (and SKU, via
  // normalizeOrder) as they were at purchase time, so later catalog edits never
  // rewrite history here. `sellable_id` is the variant row id when the line has one.
  const frozenLines = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const item of backendOrder.data?.items ?? []) {
      const key = item.variantId ? `variant:${item.variantId}` : `product:${item.productId ?? item.sellableId}`;
      map.set(key, item.image);
    }
    return map;
  }, [backendOrder.data]);

  useEffect(() => {
    if (orderQuery.data) {
      setNoteInput(orderQuery.data.note ?? '');
      const allowed = nextStatuses(orderQuery.data.status);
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
  const allowedNext = nextStatuses(order.status);
  // The money endpoints filter on the numeric row id; in demo mode `order.id`
  // already is that id.
  const moneyOrderId = backendOrder.data?.id ?? order.id;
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
    const reason = cancelReason.trim();
    if (reason.length < 3) {
      toast.error(t('admin.orders.detail.cancelReasonRequired'));
      return;
    }
    try {
      await cancelOrderMutation.mutateAsync({
        id: order.id,
        reason,
        expectedVersion: order.version,
      });
      toast.success(t('admin.orders.detail.cancelledToast'));
      setCancelConfirmOpen(false);
      setCancelReason('');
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
        <InlineProgressTrack active={orderQuery.isFetching && !orderQuery.isLoading} />
        <PresenceFade show={viewers.length > 0}>
          <div className="space-y-2">
            <div
              data-testid="presence-viewers"
              className="flex flex-wrap items-center gap-2 text-caption text-ink-muted"
            >
              <Users className="size-3.5 text-lime-700" aria-hidden="true" />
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
            <PresenceFade show={editingPeers.length > 0}>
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
            </PresenceFade>
          </div>
        </PresenceFade>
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
                          {t('admin.orders.columns.sku')}
                        </th>
                        <th scope="col" className="px-3 py-3">{t('admin.products.columns.product')}</th>
                        <th scope="col" className="px-3 py-3 text-center">{t('admin.orders.columns.items')}</th>
                        <th scope="col" className="px-3 py-3 text-right">{t('admin.products.columns.price')}</th>
                        <th scope="col" className="px-3 py-3 text-right">{t('admin.orders.columns.total')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {order.items.map((item) => {
                        // Exact variant, frozen SKU (normalizeOrder) and frozen image (§1);
                        // the current catalog is never consulted, so historical lines stay
                        // immutable.
                        const frozenKey = item.variantId ? `variant:${item.variantId}` : `product:${item.productId}`;
                        const frozenImage = frozenLines.get(frozenKey);
                        return (
                          <tr key={`${item.productId}-${item.variantId ?? 'base'}`} className="transition-colors duration-(--motion-button) hover:bg-surface-muted/40 motion-reduce:transition-none">
                            <td className="px-3 py-3 font-mono text-caption font-medium text-ink tabular-nums whitespace-nowrap">
                              {item.sku ?? '—'}
                            </td>
                            <td className="px-3 py-3">
                              <div className="flex items-center gap-3">
                                <div className="size-12 shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface-muted p-1">
                                  <LumexImage
                                    src={frozenImage ?? ''}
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
                                    <p className="text-caption font-medium text-lime-700">
                                      {getLocalized(item.variantLabel, lang)}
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
                    <div className="flex items-center justify-between text-lime-700">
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
                  {order.finance?.wholesaleGroup &&
                    (() => {
                      // Run D: the snapshot records which pricing path fired; surface a
                      // chip for volume/override/mixed so a percent-only order (and
                      // legacy Run C orders with no mode) render exactly as before.
                      const mode = order.finance?.wholesalePricingMode;
                      const modeLabel =
                        mode === 'volume'
                          ? t('adminExtra.orderWholesaleModeVolume')
                          : mode === 'override'
                            ? t('adminExtra.orderWholesaleModeOverride')
                            : mode === 'mixed'
                              ? t('adminExtra.orderWholesaleModeMixed')
                              : undefined;
                      return (
                        <div
                          data-testid="order-wholesale-tier"
                          className="flex items-center justify-between text-caption text-lime-700"
                        >
                          <span>
                            {t('adminExtra.orderWholesaleTierLine', {
                              group:
                                order.finance?.wholesaleGroup === 'vip'
                                  ? t('crm.groupMap.vip')
                                  : t('crm.groupMap.wholesale'),
                              percent: order.finance?.wholesaleDiscountPercent ?? 0,
                            })}
                          </span>
                          {modeLabel && (
                            <span className="ml-2 shrink-0 rounded-full bg-lime-100 px-2 py-0.5 text-micro font-medium text-lime-700">
                              {modeLabel}
                            </span>
                          )}
                        </div>
                      );
                    })()}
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
                    className="inline-flex min-h-11 items-center gap-2 font-mono text-lime-700 hover:underline sm:min-h-9"
                  >
                    <Phone className="size-4" aria-hidden="true" />
                    <span>{formatPhone(order.customer.phone)}</span>
                  </a>
                  {order.customer.email && (
                    <a href={`mailto:${order.customer.email}`} className="flex min-h-11 items-center break-all text-lime-700 hover:underline">{order.customer.email}</a>
                  )}
                  {order.userId && (
                    <Link
                      to={`/admin/customers/acc:${order.userId}`}
                      className="inline-flex min-h-11 items-center gap-1 text-small text-lime-700 hover:underline"
                    >
                      <Users className="size-4" aria-hidden="true" />
                      <span>{t('crm.viewProfile')}</span>
                    </Link>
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

            {/* §3 — payment operations live on the order itself. The server derives
              * `payment_status` from payment intents and attempts (PaymentEngine), so
              * this panel only records verified cash/bank movements against that engine
              * and never writes a status directly. */}
            <OrderPaymentsPanel
              backendOrderId={moneyOrderId}
              methodCode={order.payment}
              orderTotal={order.total}
              paymentStatus={order.paymentStatus}
            />
          </div>

          <div className="min-w-0 space-y-5">
            <OrderPromiseCard order={order} />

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
                        className="h-11 min-w-0 flex-1 rounded-control border border-border-strong bg-surface px-3 text-base text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 sm:h-10 sm:text-small"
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

                {!(ORDER_TRANSITIONS[order.status] ?? []).some((st) => st !== 'returned')
                  && (ORDER_TRANSITIONS[order.status] ?? []).length > 0 && (
                  /* The order has a next step in the demo model and none against the
                   * server: returning it is an RMA, not a status write. Say so instead
                   * of showing a control that can only error. */
                  <p className="text-micro text-ink-muted">{t('adminV84.rma.returnedByPipeline')}</p>
                )}

                <div className="space-y-2 border-t border-border-subtle pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="order-internal-note"
                      className="block text-caption font-semibold text-ink-muted"
                    >
                      {t('admin.orders.detail.internalNote')}
                    </label>
                    {noteSavedAt && (
                      <span className="text-micro font-medium text-lime-700">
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

                {/* Real RMAs: filing, receipts, inspection, dispositions and the
                  * refund obligation all run inline here (ReturnEngine, Backend V7 §32-§43). */}
                <OrderReturnsPanel order={order} routeId={id ?? order.id} />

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
          onOpenChange={(next) => { setCancelConfirmOpen(next); if (!next) setCancelReason(''); }}
          title={t('admin.orders.detail.cancelConfirmTitle')}
          description={t('admin.orders.detail.cancelConfirmDesc')}
          variant="destructive"
          confirmLabel={t('admin.orders.detail.cancelOrder')}
          loading={cancelOrderMutation.isPending}
          onConfirm={() => void handleCancelOrder()}
        >
          <label className="block text-caption font-medium text-ink-muted">
            {t('admin.orders.detail.cancelReasonLabel')}
            <Textarea
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder={t('admin.orders.detail.cancelReasonPlaceholder')}
              rows={3}
              className="mt-1"
              disabled={cancelOrderMutation.isPending}
            />
          </label>
        </ConfirmDialog>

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
