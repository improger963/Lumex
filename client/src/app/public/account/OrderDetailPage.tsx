import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowLeft,
  FileText,
  CreditCard,
  Package,
  RotateCcw,
  Search,
  Truck,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { StatusBadge } from '../../../components/admin/StatusBadge';
import { getPaymentStatusTone, StatusPill } from '../../../components/admin/StatusPill';
import { Breadcrumbs } from '../../../components/common/Breadcrumbs';
import { PromisedDates } from '../../../components/delivery/PromisedDates';
import { LumexImage } from '../../../components/common/LumexImage';
import { Money } from '../../../components/common/Money';
import { MessengerLinks } from '../../../components/communication/MessengerLinks';
import { OrderTimeline } from '../../../components/order/OrderTimeline';
import { Button } from '../../../components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/dialog';
import { Skeleton } from '../../../components/ui/skeleton';
import { useFocusHeading } from '../../../hooks/useFocusHeading';
import { usePromisedLabel } from '../../../hooks/useDelivery';
import { useCancelMyOrder, useMyOrder } from '../../../hooks/useOrders';
import { useProductsByIds } from '../../../hooks/useProducts';
import { useStoreSettings } from '../../../hooks/useStoreSettings';
import {
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  REGIONS,
  SHIPPING_METHODS,
} from '../../../lib/constants';
import { computeIncludedVat } from '../../../lib/pricing';
import { usePageSeo } from '../../../lib/seo';
import { formatAmd, formatDateTime, formatPhone, getLocalized } from '../../../lib/utils';
import { api } from '../../../services/apiClient';
import type { Locale } from '../../../services/types';
import { useCartStore } from '../../../store/cartStore';
import { useUiStore } from '../../../store/uiStore';

const CANCEL_WINDOW_MS = 60 * 60 * 1000;

export function OrderDetailPage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const lang = useUiStore((s) => s.lang) as Locale;
  const setContactContext = useUiStore((s) => s.setContactContext);
  const headingRef = useFocusHeading();
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);

  const orderQuery = useMyOrder(id);
  const cancelMutation = useCancelMyOrder();
  const { data: settings } = useStoreSettings();
  const regions =
    settings?.regions && settings.regions.length > 0 ? settings.regions : REGIONS;
  const orderProductIds = useMemo(
    () => (orderQuery.data?.items ?? []).map((i) => i.productId),
    [orderQuery.data],
  );
  const productsQuery = useProductsByIds(orderProductIds, false);

  usePageSeo({
    title: id ? t('account.order.title', { id }) : '',
    description: t('pages.homeSeoDesc'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  const productsById = useMemo(() => {
    const items = productsQuery.data ?? [];
    return Object.fromEntries(items.map((p) => [p.id, p]));
  }, [productsQuery.data]);

  const order = orderQuery.data;

  const promisedLabel = usePromisedLabel(
    order?.promisedMinDate && order?.promisedMaxDate
      ? {
          minDate: order.promisedMinDate,
          maxDate: order.promisedMaxDate,
          mode: order.promisedMode,
        }
      : null,
  );

  useEffect(() => {
    if (!order) {
      setContactContext({ type: 'generic' });
      return;
    }
    setContactContext({ type: 'order', orderId: order.id });
    return () => {
      setContactContext({ type: 'generic' });
    };
  }, [order, setContactContext]);

  const canCancel = useMemo(() => {
    if (!order || order.status !== 'new') return false;
    const ageMs = Date.now() - new Date(order.createdAt).getTime();
    return ageMs <= CANCEL_WINDOW_MS;
  }, [order]);

  const handleRepeatOrder = async () => {
    if (!order) return;
    let latestProductsById = productsById;
    try {
      const fresh = await api.getProductsByIds(
        order.items.map((i) => i.productId),
        false,
      );
      latestProductsById = Object.fromEntries(fresh.map((p) => [p.id, p]));
    } catch {
      // fall back to cached productsById
    }

    const cartState = useCartStore.getState();
    const skippedNames: string[] = [];
    let addedCount = 0;

    for (const item of order.items) {
      const product = latestProductsById[item.productId];
      const itemLabel = getLocalized(item.name, lang);
      const variant = item.variantId
        ? product?.variants?.find((v) => v.id === item.variantId)
        : undefined;
      const stock = variant?.stock ?? product?.stock ?? 0;

      if (!product || !product.active || stock <= 0) {
        skippedNames.push(itemLabel);
        continue;
      }

      const existingInCart =
        cartState.items.find(
          (ci) =>
            ci.productId === product.id &&
            (ci.variantId ?? undefined) === (item.variantId ?? undefined),
        )?.qty ?? 0;
      const availableToAdd = Math.max(0, stock - existingInCart);
      const qtyToAdd = Math.min(item.qty, availableToAdd);

      if (qtyToAdd <= 0) {
        skippedNames.push(itemLabel);
        continue;
      }

      cartState.add(product.id, qtyToAdd, {
        ...(item.variantId ? { variantId: item.variantId } : {}),
        expectedPrice: item.price,
      });
      addedCount += 1;
    }

    if (addedCount === 0) {
      toast.error(t('account.orders.repeatAllOutOfStock'));
      return;
    }

    if (skippedNames.length > 0) {
      toast.warning(
        t('account.orders.repeatSkipped', { names: skippedNames.join(', ') }),
      );
    }
    toast.success(t('account.orders.repeatToast'));
  };

  const handleConfirmCancel = async () => {
    if (!order) return;
    try {
      await cancelMutation.mutateAsync(order.id);
      setCancelDialogOpen(false);
      toast.success(t('account.orders.cancelSuccess'));
    } catch {
      toast.error(t('common.errorDescription'));
    }
  };

  if (orderQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full rounded-card" />
        <Skeleton className="h-48 w-full rounded-card" />
        <Skeleton className="h-64 w-full rounded-card" />
      </div>
    );
  }

  if (orderQuery.isError || !order) {
    return (
      <div className="flex flex-col items-center justify-center space-y-4 rounded-card border border-border-subtle bg-surface px-6 py-12 text-center shadow-1">
        <div className="flex size-14 items-center justify-center rounded-full border border-status-danger/25 bg-status-danger/10 text-status-danger">
          <AlertCircle className="size-7" aria-hidden="true" strokeWidth={1.75} />
        </div>
        <div className="space-y-1">
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="font-heading text-h3 font-bold text-ink outline-none"
          >
            {t('account.order.notFound')}
          </h1>
          <p className="text-small text-ink-muted">
            {t('account.order.notFoundDesc')}
          </p>
        </div>
        <Button
          variant="secondary"
          nativeButton={false}
          render={<Link to="/account/orders" />}
        >
          <ArrowLeft className="size-4" aria-hidden="true" strokeWidth={1.75} />
          <span>{t('account.order.backToOrders')}</span>
        </Button>
      </div>
    );
  }

  const regionObj = regions.find((r) => r.id === order.shipping.region);
  const shippingMethodObj = SHIPPING_METHODS.find(
    (m) => m.id === order.shipping.method,
  );
  const paymentMethodObj = PAYMENT_METHODS.find((p) => p.id === order.payment);
  const paymentStatusCfg = PAYMENT_STATUSES[order.paymentStatus ?? 'unpaid'];
  const formattedDate = formatDateTime(order.createdAt, lang);
  const closedOrder = order.status === 'cancelled' || order.status === 'returned';
  const vatRate = order.vatRate ?? settings?.vatRate ?? 20;
  const vatAmount = order.vatAmount ?? computeIncludedVat(order.total, vatRate);
  const structuredAddress = [
    order.shipping.street,
    order.shipping.building,
    order.shipping.apartment,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Breadcrumbs
          items={[
            { label: t('account.orders.title'), to: '/account/orders' },
            { label: `#${order.id}` },
          ]}
        />
        <Link
          to="/account/orders"
          className="inline-flex min-h-11 items-center gap-2 text-small font-semibold text-lime-700 underline-offset-4 transition-colors duration-(--motion-button) hover:underline motion-reduce:transition-none"
        >
          <ArrowLeft className="size-4" aria-hidden="true" strokeWidth={1.75} />
          <span>{t('account.order.backToOrders')}</span>
        </Link>
      </div>

      {/* Header + Timeline Card */}
      <div className="space-y-6 rounded-card border border-border-subtle bg-surface p-4 shadow-1 sm:p-6">
        <div className="flex flex-col gap-5">
          <div className="min-w-0 space-y-2">
            <p className="text-overline uppercase text-ink-muted">{t('purchase.orderNumber')}</p>
            <div className="flex flex-wrap items-center gap-3">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="break-all font-mono text-price-lg font-bold text-ink outline-none tabular-nums"
              >
                {order.id}
              </h1>
              <StatusBadge status={order.status} dot />
              <StatusPill tone={getPaymentStatusTone(order.paymentStatus)} dot>
                {getLocalized(paymentStatusCfg.label, lang)}
              </StatusPill>
            </div>
            <p className="text-caption text-ink-muted tabular-nums">
              <time dateTime={order.createdAt}>{formattedDate}</time>
            </p>
            {promisedLabel && !closedOrder && (
              <p
                data-testid="account-order-promised-delivery"
                className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small font-semibold text-ink"
              >
                <Truck className="size-4 shrink-0 text-lime-700" aria-hidden="true" />
                <span>
                  {t(order.promisedAdjustedAt ? 'delivery.order.promisedAdjusted' : 'delivery.order.promisedTitle')}: {promisedLabel}
                </span>
                <PromisedDates
                  minDate={order.promisedMinDate}
                  maxDate={order.promisedMaxDate}
                  className="font-normal"
                />
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-4">
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => void handleRepeatOrder()}
              disabled={productsQuery.isLoading}
            >
              <RotateCcw className="size-4" aria-hidden="true" strokeWidth={1.75} />
              <span>{t('account.orders.repeat')}</span>
            </Button>

            <Button
              variant="secondary"
              size="sm"
              nativeButton={false}
              render={<Link to={`/invoice/${order.id}`} />}
            >
              <FileText className="size-4" aria-hidden="true" strokeWidth={1.75} />
              <span>{t('checkoutExtra.invoicePrint')}</span>
            </Button>

            <Button
              variant="secondary"
              size="sm"
              nativeButton={false}
              render={
                <Link
                  to={`/track-order?orderId=${order.id}&phone=${encodeURIComponent(order.customer.phone)}`}
                />
              }
            >
              <Search className="size-4" aria-hidden="true" strokeWidth={1.75} />
              <span>{t('account.order.track')}</span>
            </Button>

            {canCancel && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-status-danger no-underline hover:bg-status-danger/10 hover:text-status-danger"
                onClick={() => setCancelDialogOpen(true)}
              >
                <XCircle className="size-4" aria-hidden="true" strokeWidth={1.75} />
                <span>{t('account.orders.cancel')}</span>
              </Button>
            )}
          </div>
        </div>

        <div className="border-t border-border-subtle pt-5">
          <p className="mb-2 text-small font-semibold text-ink">
            {t('account.order.timeline')}
          </p>
          <OrderTimeline
            status={order.status}
            note={order.note}
            history={order.statusHistory}
            promisedLabel={promisedLabel ?? undefined}
            promisedAdjusted={Boolean(order.promisedAdjustedAt)}
          />
        </div>
      </div>

      {/* Items + Totals */}
      <div className="space-y-5 rounded-card border border-border-subtle bg-surface p-4 shadow-1 sm:p-6">
        <h2 className="font-heading text-h4 text-ink">
          {t('account.order.items')}
        </h2>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 divide-y divide-border-subtle">
          {order.items.map((item) => {
            const product = productsById[item.productId];
            const itemName = getLocalized(item.name, lang);
            const itemImage = item.image ?? product?.images[0];
            const itemSku = item.sku ?? product?.sku;
            return (
              <div
                key={`${item.productId}::${item.variantId ?? ''}`}
                className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 py-4 first:pt-0 last:pb-0"
              >
                <div className="flex min-w-0 flex-1 basis-56 items-start gap-3">
                  <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-control border border-border-subtle bg-surface p-1">
                    {itemImage ? (
                      <LumexImage
                        src={itemImage}
                        alt={itemName}
                        fit="contain"
                        sizes="56px"
                        className="size-full"
                      />
                    ) : (
                      <Package className="size-5 text-ink-muted" aria-hidden="true" strokeWidth={1.75} />
                    )}
                  </div>
                  <div className="min-w-0 space-y-1">
                    {product ? (
                      <Link
                        to={`/product/${product.slug}${item.variantId ? `?variant=${encodeURIComponent(item.variantId)}` : ''}`}
                        className="line-clamp-2 break-words text-small font-semibold text-ink decoration-lime-700 underline-offset-4 transition-colors duration-(--motion-button) hover:text-lime-700 hover:underline motion-reduce:transition-none"
                      >
                        {itemName}
                      </Link>
                    ) : (
                      <p className="line-clamp-2 break-words text-small font-semibold text-ink">
                        {itemName}
                      </p>
                    )}
                    {item.variantLabel && (
                      <p className="break-words text-caption text-ink-muted">
                        {getLocalized(item.variantLabel, lang)}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 text-caption text-ink-muted tabular-nums">
                      {itemSku && (
                        <span className="font-mono">{itemSku}</span>
                      )}
                      <span>
                        ×{item.qty} · <Money amount={item.price} />
                      </span>
                    </div>
                  </div>
                </div>
                <span className="shrink-0 text-small font-bold text-ink tabular-nums">
                  <Money amount={item.price * item.qty} />
                </span>
              </div>
            );
          })}
        </div>

        <div className="space-y-3 self-start rounded-control bg-surface-muted p-4 text-small">
          <div className="flex flex-wrap justify-between gap-2 text-ink-muted">
            <span>{t('checkout.summary.subtotal')}</span>
            <span className="font-medium text-ink tabular-nums">
              <Money amount={order.subtotal} />
            </span>
          </div>
          {order.discount > 0 && (
            <div className="flex flex-wrap justify-between gap-2 break-words text-lime-700">
              <span>
                {t('checkout.summary.discount')}
                {order.couponCode ? ` (${order.couponCode})` : ''}
              </span>
              <span className="font-medium tabular-nums">
                - <Money amount={order.discount} />
              </span>
            </div>
          )}
          <div className="flex flex-wrap justify-between gap-2 text-ink-muted">
            <span>{t('checkout.summary.shipping')}</span>
            <span className="font-medium text-ink tabular-nums">
              {order.shipping.cost === 0 ? (
                t('checkout.summary.free')
              ) : (
                <Money amount={order.shipping.cost} />
              )}
            </span>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border-subtle pt-4">
            <span className="text-small font-semibold text-ink-muted">{t('checkout.summary.total')}</span>
            <span className="text-price-lg font-bold text-ink tabular-nums">
              <Money amount={order.total} />
            </span>
          </div>
          <p className="text-caption text-ink-muted">
            {t('cartExtra.vatIncludedNotice', {
              rate: vatRate,
              amount: formatAmd(vatAmount),
            })}
          </p>
        </div>
        </div>
      </div>

      {/* Delivery & Payment */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-2 rounded-card border border-border-subtle bg-surface p-5 shadow-1">
          <h2 className="flex items-center gap-2 font-heading text-h4 text-ink">
            <Truck className="size-5 text-lime-700" aria-hidden="true" strokeWidth={1.75} />
            {t('account.order.delivery')}
          </h2>
          <div className="space-y-2 break-words text-small text-ink-muted">
            <p className="font-medium text-ink">
              {order.customer.name} ({formatPhone(order.customer.phone)})
            </p>
            <p>
              {regionObj
                ? getLocalized(regionObj.name, lang)
                : order.shipping.region}
              , {order.shipping.city}
            </p>
            <p>{structuredAddress || order.shipping.address}</p>
            {order.shipping.notes && (
              <p className="text-caption">{order.shipping.notes}</p>
            )}
            <p className="pt-1 font-medium text-ink">
              {shippingMethodObj
                ? getLocalized(shippingMethodObj.label, lang)
                : order.shipping.method}
            </p>
            {order.shipping.eta && !closedOrder && (
              <p className="text-caption">
                {t('checkoutExtra.etaLabel')}: {getLocalized(order.shipping.eta, lang)}
              </p>
            )}
          </div>
        </div>

        <div className="space-y-2 rounded-card border border-border-subtle bg-surface p-5 shadow-1">
          <h2 className="flex items-center gap-2 font-heading text-h4 text-ink">
            <CreditCard className="size-5 text-lime-700" aria-hidden="true" strokeWidth={1.75} />
            {t('account.order.payment')}
          </h2>
          <div className="space-y-2 break-words text-small text-ink-muted">
            <p className="font-medium text-ink">
              {paymentMethodObj
                ? getLocalized(paymentMethodObj.label, lang)
                : order.payment}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1 text-caption">
              <span>{t('checkoutExtra.paymentStatusLabel')}:</span>
              <StatusPill tone={getPaymentStatusTone(order.paymentStatus)} dot>
                {getLocalized(paymentStatusCfg.label, lang)}
              </StatusPill>
            </div>
            {paymentMethodObj?.isOnline && <p className="rounded-control bg-lime-50 p-3 text-caption text-lime-800">{t('purchase.demoDescription')}</p>}
            {order.note && <p className="pt-1 text-caption">{order.note}</p>}
          </div>
        </div>
      </div>

      <div className="rounded-card border border-border-subtle bg-surface p-5 shadow-1">
        <MessengerLinks
          context={{ type: 'order', orderId: order.id }}
          title={t('comm.messengers.askOrderTitle')}
          showCallUs={false}
          variant="pills"
        />
      </div>

      {/* Cancel confirmation dialog */}
      <Dialog open={cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
        <DialogContent width="sm" className="lumex-customer-surface">
          <DialogHeader>
            <DialogTitle>{t('account.orders.cancelConfirm')}</DialogTitle>
            <DialogDescription>
              {t('account.orders.cancelConfirmDesc')}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="pt-0">
            <p className="break-all font-mono text-small font-semibold text-ink">{order.id}</p>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setCancelDialogOpen(false)}
              disabled={cancelMutation.isPending}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleConfirmCancel()}
              loading={cancelMutation.isPending}
            >
              <span>{t('account.orders.cancel')}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
