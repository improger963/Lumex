import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowLeft,
  Package,
  RotateCcw,
  Search,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { StatusBadge } from '../../../components/admin/StatusBadge';
import { Breadcrumbs } from '../../../components/common/Breadcrumbs';
import { LumexImage } from '../../../components/common/LumexImage';
import { Money } from '../../../components/common/Money';
import { OrderTimeline } from '../../../components/order/OrderTimeline';
import { Button } from '../../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/dialog';
import { Skeleton } from '../../../components/ui/skeleton';
import { useFocusHeading } from '../../../hooks/useFocusHeading';
import { useCancelMyOrder, useMyOrder } from '../../../hooks/useOrders';
import { useProductsByIds } from '../../../hooks/useProducts';
import { useStoreSettings } from '../../../hooks/useStoreSettings';
import {
  PAYMENT_METHODS,
  REGIONS,
  SHIPPING_METHODS,
} from '../../../lib/constants';
import { usePageSeo } from '../../../lib/seo';
import { formatDateTime, formatPhone, getLocalized } from '../../../lib/utils';
import { api } from '../../../services/apiClient';
import type { Locale } from '../../../services/types';
import { useCartStore } from '../../../store/cartStore';
import { useUiStore } from '../../../store/uiStore';

const CANCEL_WINDOW_MS = 60 * 60 * 1000;

export function OrderDetailPage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const lang = useUiStore((s) => s.lang) as Locale;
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
    title: id ? `${t('account.order.title', { id })} — LUMEX` : 'LUMEX',
    description: t('pages.homeSeoDesc'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  const productsById = useMemo(() => {
    const items = productsQuery.data ?? [];
    return Object.fromEntries(items.map((p) => [p.id, p]));
  }, [productsQuery.data]);

  const order = orderQuery.data;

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
      if (!product || !product.active || product.stock <= 0) {
        skippedNames.push(itemLabel);
        continue;
      }

      const existingInCart =
        cartState.items.find((ci) => ci.productId === product.id)?.qty ?? 0;
      const availableToAdd = Math.max(0, product.stock - existingInCart);
      const qtyToAdd = Math.min(item.qty, availableToAdd);

      if (qtyToAdd <= 0) {
        skippedNames.push(itemLabel);
        continue;
      }

      cartState.add(product.id, qtyToAdd);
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
        <Skeleton className="h-24 w-full rounded-lg" />
        <Skeleton className="h-48 w-full rounded-lg" />
        <Skeleton className="h-64 w-full rounded-lg" />
      </div>
    );
  }

  if (orderQuery.isError || !order) {
    return (
      <div className="flex flex-col items-center justify-center space-y-4 rounded-lg border border-lumex-mist bg-white px-6 py-12 text-center shadow-card">
        <div className="flex size-14 items-center justify-center rounded-full bg-lumex-error/10 text-lumex-error">
          <AlertCircle className="size-7" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="font-heading text-h3 font-bold text-lumex-graphite outline-none"
          >
            {t('account.order.notFound')}
          </h1>
          <p className="text-small text-lumex-stone">
            {t('account.order.notFoundDesc')}
          </p>
        </div>
        <Button
          variant="outline"
          nativeButton={false}
          render={<Link to="/account/orders" />}
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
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
  const formattedDate = formatDateTime(order.createdAt, lang);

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
          className="inline-flex items-center gap-1.5 text-small font-medium text-lumex-mint-deep underline-offset-4 transition-colors hover:underline"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          <span>{t('account.order.backToOrders')}</span>
        </Link>
      </div>

      {/* Header + Timeline Card */}
      <div className="space-y-6 rounded-lg border border-lumex-mist bg-white p-6 shadow-card">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-3">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="font-heading text-h2 font-bold text-lumex-graphite outline-none tabular-nums"
              >
                {order.id}
              </h1>
              <StatusBadge status={order.status} dot />
            </div>
            <p className="text-caption text-lumex-stone tabular-nums">
              {formattedDate}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => void handleRepeatOrder()}
              disabled={productsQuery.isLoading}
            >
              <RotateCcw className="size-4" aria-hidden="true" />
              <span>{t('account.orders.repeat')}</span>
            </Button>

            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={
                <Link
                  to={`/track-order?orderId=${order.id}&phone=${encodeURIComponent(order.customer.phone)}`}
                />
              }
            >
              <Search className="size-4" aria-hidden="true" />
              <span>{t('account.order.track')}</span>
            </Button>

            {canCancel && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-lumex-error hover:bg-lumex-error/10 hover:text-lumex-error"
                onClick={() => setCancelDialogOpen(true)}
              >
                <XCircle className="size-4" aria-hidden="true" />
                <span>{t('account.orders.cancel')}</span>
              </Button>
            )}
          </div>
        </div>

        <div className="border-t border-lumex-mist pt-5">
          <p className="mb-2 text-small font-semibold text-lumex-graphite">
            {t('account.order.timeline')}
          </p>
          <OrderTimeline status={order.status} note={order.note} />
        </div>
      </div>

      {/* Items + Totals */}
      <div className="space-y-5 rounded-lg border border-lumex-mist bg-white p-6 shadow-card">
        <h2 className="font-heading text-h3 font-semibold text-lumex-graphite">
          {t('account.order.items')}
        </h2>

        <div className="divide-y divide-lumex-mist">
          {order.items.map((item) => {
            const product = productsById[item.productId];
            const itemName = getLocalized(item.name, lang);
            return (
              <div
                key={item.productId}
                className="flex items-center justify-between gap-4 py-3.5 first:pt-0 last:pb-0"
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-md border border-lumex-mist bg-lumex-sand">
                    {product?.images[0] ? (
                      <LumexImage
                        src={product.images[0]}
                        alt={itemName}
                        className="size-full object-cover"
                      />
                    ) : (
                      <Package className="size-5 text-lumex-stone" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    {product ? (
                      <Link
                        to={`/product/${product.slug}`}
                        className="line-clamp-1 text-small font-medium text-lumex-graphite decoration-lumex-mint underline-offset-4 transition-colors hover:text-lumex-mint-deep hover:underline"
                      >
                        {itemName}
                      </Link>
                    ) : (
                      <p className="line-clamp-1 text-small font-medium text-lumex-graphite">
                        {itemName}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 text-caption text-lumex-stone tabular-nums">
                      {product?.sku && (
                        <span className="font-mono">{product.sku}</span>
                      )}
                      <span>
                        ×{item.qty} · <Money amount={item.price} />
                      </span>
                    </div>
                  </div>
                </div>
                <span className="shrink-0 font-mono text-small font-semibold text-lumex-graphite tabular-nums">
                  <Money amount={item.price * item.qty} />
                </span>
              </div>
            );
          })}
        </div>

        <div className="space-y-2 border-t border-lumex-mist pt-4 text-small">
          <div className="flex justify-between text-lumex-stone">
            <span>{t('checkout.summary.subtotal')}</span>
            <span className="font-mono text-lumex-graphite tabular-nums">
              <Money amount={order.subtotal} />
            </span>
          </div>
          {order.discount > 0 && (
            <div className="flex justify-between text-lumex-mint-deep">
              <span>
                {t('checkout.summary.discount')}
                {order.couponCode ? ` (${order.couponCode})` : ''}
              </span>
              <span className="font-mono font-medium tabular-nums">
                - <Money amount={order.discount} />
              </span>
            </div>
          )}
          <div className="flex justify-between text-lumex-stone">
            <span>{t('checkout.summary.shipping')}</span>
            <span className="font-mono text-lumex-graphite tabular-nums">
              {order.shipping.cost === 0 ? (
                t('checkout.summary.free')
              ) : (
                <Money amount={order.shipping.cost} />
              )}
            </span>
          </div>
          <div className="flex items-baseline justify-between border-t-2 border-lumex-mint/40 pt-3 font-heading text-lg font-bold text-lumex-graphite">
            <span>{t('checkout.summary.total')}</span>
            <span className="font-mono text-price-lg font-bold text-lumex-graphite tabular-nums">
              <Money amount={order.total} />
            </span>
          </div>
        </div>
      </div>

      {/* Delivery & Payment */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-2 rounded-lg border border-lumex-mist bg-white p-5 shadow-card">
          <h2 className="font-heading text-base font-semibold text-lumex-graphite">
            {t('account.order.delivery')}
          </h2>
          <div className="space-y-1 text-small text-lumex-stone">
            <p className="font-medium text-lumex-graphite">
              {order.customer.name} ({formatPhone(order.customer.phone)})
            </p>
            <p>
              {regionObj
                ? getLocalized(regionObj.name, lang)
                : order.shipping.region}
              , {order.shipping.city}
            </p>
            <p>{order.shipping.address}</p>
            <p className="pt-1 font-medium text-lumex-graphite">
              {shippingMethodObj
                ? getLocalized(shippingMethodObj.label, lang)
                : order.shipping.method}
            </p>
          </div>
        </div>

        <div className="space-y-2 rounded-lg border border-lumex-mist bg-white p-5 shadow-card">
          <h2 className="font-heading text-base font-semibold text-lumex-graphite">
            {t('account.order.payment')}
          </h2>
          <div className="space-y-1 text-small text-lumex-stone">
            <p className="font-medium text-lumex-graphite">
              {paymentMethodObj
                ? getLocalized(paymentMethodObj.label, lang)
                : order.payment}
            </p>
            {order.note && <p className="pt-1 text-caption">{order.note}</p>}
          </div>
        </div>
      </div>

      {/* Cancel confirmation dialog */}
      <Dialog open={cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('account.orders.cancelConfirm')}</DialogTitle>
            <DialogDescription>
              {t('account.orders.cancelConfirmDesc')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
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
