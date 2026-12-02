import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Phone, Printer, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { StatusBadge } from '../../components/admin/StatusBadge';
import { ErrorState } from '../../components/common/ErrorState';
import { LineAccent } from '../../components/common/LineAccent';
import { LumexImage } from '../../components/common/LumexImage';
import { SparkSpinner } from '../../components/common/SparkSpinner';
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
  useAdminUpdateOrderStatus,
  useStoreSettings,
} from '../../features/admin';
import { ORDER_STATUSES, ORDER_TRANSITIONS, REGIONS } from '../../lib/constants';
import { formatAmd, formatPhone, formatShortDate, getLocalized } from '../../lib/utils';
import { ApiError, type Locale, type OrderStatus, type Product } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;

  const orderQuery = useAdminOrder(id ?? '');
  const productsQuery = useAdminProducts({ page: 1, pageSize: 1000 });
  const settingsQuery = useStoreSettings();
  const updateStatusMutation = useAdminUpdateOrderStatus();
  const updateNoteMutation = useAdminUpdateOrderNote();
  const cancelOrderMutation = useAdminCancelOrder();

  const [selectedStatus, setSelectedStatus] = useState<OrderStatus | ''>('');
  const [noteInput, setNoteInput] = useState('');
  const [noteSavedAt, setNoteSavedAt] = useState<string | null>(null);
  const [statusConfirmOpen, setStatusConfirmOpen] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);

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
        <Skeleton className="h-10 w-64" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[2fr_1fr]">
          <Skeleton className="h-80" />
          <Skeleton className="h-80" />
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

  const handleApplyStatus = async () => {
    if (!selectedStatus) return;
    try {
      await updateStatusMutation.mutateAsync({
        id: order.id,
        status: selectedStatus,
      });
      toast.success(t('admin.orders.statusUpdatedToast'));
      setStatusConfirmOpen(false);
    } catch (err) {
      toast.error(
        err instanceof ApiError && err.code === 'INVALID_STATUS_TRANSITION'
          ? t('admin.orders.invalidTransition')
          : t('common.error'),
      );
    }
  };

  const handleSaveNote = async () => {
    try {
      await updateNoteMutation.mutateAsync({ id: order.id, note: noteInput });
      setNoteSavedAt(formatShortDate(new Date().toISOString(), lang));
      toast.success(t('admin.orders.detail.noteSavedToast'));
    } catch {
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
    <div className="space-y-6">
      <AdminPageHeader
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
      />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-6">
          <Card className="rounded-lg border-lumex-mist bg-white shadow-card">
            <CardHeader className="space-y-2 pb-4">
              <CardTitle className="font-heading text-h3 font-semibold text-lumex-graphite">
                {t('admin.orders.detail.itemsTitle')}
              </CardTitle>
              <LineAccent animate={false} />
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-small">
                  <thead className="border-b border-lumex-mist bg-lumex-sand text-caption font-semibold text-lumex-stone">
                    <tr>
                      <th scope="col" className="px-3 py-2.5">
                        {t('admin.orders.itemCodeLabel')}
                      </th>
                      <th scope="col" className="px-3 py-2.5">{t('admin.products.columns.product')}</th>
                      <th scope="col" className="px-3 py-2.5 text-center">{t('admin.orders.columns.items')}</th>
                      <th scope="col" className="px-3 py-2.5 text-right">{t('admin.products.columns.price')}</th>
                      <th scope="col" className="px-3 py-2.5 text-right">{t('admin.orders.columns.total')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-lumex-mist">
                    {order.items.map((item) => {
                      const prod = productMap.get(item.productId);
                      return (
                        <tr key={item.productId}>
                          <td className="px-3 py-3 font-mono text-caption font-medium text-lumex-graphite tabular-nums whitespace-nowrap">
                            {prod?.internalCode ? `#${prod.internalCode}` : '—'}
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-3">
                              <div className="size-10 shrink-0 overflow-hidden rounded-md border border-lumex-mist bg-lumex-sand">
                                <LumexImage
                                  src={prod?.images[0] ?? ''}
                                  alt={getLocalized(item.name, lang)}
                                  className="size-full object-cover"
                                />
                              </div>
                              <div className="min-w-0">
                                <p className="font-medium text-lumex-graphite">
                                  {getLocalized(item.name, lang)}
                                </p>
                                {(prod?.internalCode || prod?.sku) && (
                                  <p className="font-mono text-caption text-lumex-stone">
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
                          <td className="px-3 py-3 text-center font-mono tabular-nums">
                            {item.qty}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums">
                            {formatAmd(item.price)}
                          </td>
                          <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums">
                            {formatAmd(item.price * item.qty)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="space-y-2 border-t border-lumex-mist pt-4 text-small">
                <div className="flex justify-between">
                  <span className="text-lumex-stone">{t('checkout.summary.subtotal')}</span>
                  <span className="font-mono tabular-nums">{formatAmd(order.subtotal)}</span>
                </div>
                {order.discount > 0 && (
                  <div className="flex items-center justify-between text-lumex-mint-deep">
                    <span className="flex items-center gap-2">
                      <span>{t('checkout.summary.discount')}</span>
                      {order.couponCode && (
                        <Badge
                          variant="outline"
                          className="border-lumex-mint/40 bg-lumex-mint-soft font-mono text-caption text-lumex-mint-deep"
                        >
                          {order.couponCode}
                        </Badge>
                      )}
                    </span>
                    <span className="font-mono font-semibold tabular-nums">
                      -{formatAmd(order.discount)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-lumex-stone">{t('checkout.summary.shipping')}</span>
                  <span className="font-mono tabular-nums">
                    {order.shipping.cost === 0
                      ? t('checkout.summary.free')
                      : formatAmd(order.shipping.cost)}
                  </span>
                </div>
                <div className="flex justify-between border-t-2 border-lumex-mint/40 pt-3 font-heading text-price-lg font-bold text-lumex-graphite">
                  <span>{t('checkout.summary.total')}</span>
                  <span className="font-mono tabular-nums">{formatAmd(order.total)}</span>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Card className="rounded-lg border-lumex-mist bg-white shadow-card">
              <CardHeader className="space-y-2 pb-3">
                <CardTitle className="font-heading text-base font-semibold text-lumex-graphite">
                  {t('admin.orders.detail.customerTitle')}
                </CardTitle>
                <LineAccent animate={false} />
              </CardHeader>
              <CardContent className="space-y-2 text-small">
                <p className="font-semibold text-lumex-graphite">
                  {order.customer.name}
                </p>
                <a
                  href={`tel:${order.customer.phone}`}
                  className="inline-flex items-center gap-1.5 font-mono text-lumex-mint-deep hover:underline"
                >
                  <Phone className="size-3.5" aria-hidden="true" />
                  <span>{formatPhone(order.customer.phone)}</span>
                </a>
                {order.customer.email && (
                  <p className="text-lumex-stone">{order.customer.email}</p>
                )}
              </CardContent>
            </Card>

            <Card className="rounded-lg border-lumex-mist bg-white shadow-card">
              <CardHeader className="space-y-2 pb-3">
                <CardTitle className="font-heading text-base font-semibold text-lumex-graphite">
                  {t('admin.orders.detail.shippingTitle')} &amp;{' '}
                  {t('admin.orders.detail.paymentTitle')}
                </CardTitle>
                <LineAccent animate={false} />
              </CardHeader>
              <CardContent className="space-y-1.5 text-small">
                <p className="font-medium text-lumex-graphite">
                  {order.shipping.method === 'pickup'
                    ? t('checkout.delivery.pickup')
                    : t('checkout.delivery.courier')}
                </p>
                <p className="text-lumex-stone">
                  {regionLabel}, {order.shipping.city}
                </p>
                <p className="text-lumex-graphite">{order.shipping.address}</p>
                <p className="pt-1 text-caption font-medium text-lumex-stone">
                  {order.payment === 'cash_on_delivery'
                    ? t('checkout.payment.cash')
                    : t('checkout.payment.transfer')}
                </p>
              </CardContent>
            </Card>
          </div>
        </div>

        <div className="space-y-6 lg:sticky lg:top-24">
          <Card className="rounded-lg border-lumex-mist bg-white shadow-card">
            <CardHeader className="space-y-2 pb-3">
              <CardTitle className="font-heading text-base font-semibold text-lumex-graphite">
                {t('account.order.timeline')}
              </CardTitle>
              <LineAccent animate={false} />
            </CardHeader>
            <CardContent>
              <OrderTimeline status={order.status} note={order.note} />
            </CardContent>
          </Card>

          <Card className="no-print rounded-lg border-lumex-mist bg-white shadow-card">
            <CardHeader className="space-y-2 pb-3">
              <CardTitle className="font-heading text-base font-semibold text-lumex-graphite">
                {t('admin.orders.detail.statusSection')}
              </CardTitle>
              <LineAccent animate={false} />
            </CardHeader>
            <CardContent className="space-y-4">
              {allowedNext.length > 0 && (
                <div className="space-y-2">
                  <label
                    htmlFor="order-status-select"
                    className="block text-caption font-medium text-lumex-stone"
                  >
                    {t('admin.orders.detail.changeStatus')}
                  </label>
                  <div className="flex gap-2">
                    <select
                      id="order-status-select"
                      value={selectedStatus}
                      onChange={(e) =>
                        setSelectedStatus(e.target.value as OrderStatus)
                      }
                      className="h-11 sm:h-10 min-w-0 flex-1 rounded-md border border-lumex-mist bg-card px-2.5 text-small text-lumex-graphite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint-deep"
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
                      className="h-10"
                    >
                      {t('admin.orders.detail.applyStatus')}
                    </Button>
                  </div>
                </div>
              )}

              <div className="space-y-2 border-t border-lumex-mist pt-4">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="order-internal-note"
                    className="block text-caption font-medium text-lumex-stone"
                  >
                    {t('admin.orders.detail.internalNote')}
                  </label>
                  {noteSavedAt && (
                    <span className="text-[11px] text-lumex-mint-deep">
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
                  variant="outline"
                  size="sm"
                  onClick={() => void handleSaveNote()}
                  disabled={updateNoteMutation.isPending}
                >
                  {updateNoteMutation.isPending && <SparkSpinner size={14} />}
                  <span>{t('admin.orders.detail.saveNote')}</span>
                </Button>
              </div>

              {order.status !== 'cancelled' && order.status !== 'delivered' && (
                <div className="space-y-2 border-t border-lumex-mist pt-4">
                  <p className="text-eyebrow uppercase text-lumex-error">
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
        onConfirm={() => void handleApplyStatus()}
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
    </div>
  );
}
