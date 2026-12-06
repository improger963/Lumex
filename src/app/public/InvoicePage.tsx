import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { AlertCircle, ArrowLeft, Printer } from 'lucide-react';
import { StatusPill, getPaymentStatusTone } from '../../components/admin/StatusPill';
import { Money } from '../../components/common/Money';
import { SparkSpinner } from '../../components/common/SparkSpinner';
import { Button } from '../../components/ui/button';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { useSiteBrand } from '../../hooks/useContent';
import { PromisedDates } from '../../components/delivery/PromisedDates';
import { usePromisedLabel } from '../../hooks/useDelivery';
import { PAYMENT_METHODS, PAYMENT_STATUSES, REGIONS, SHIPPING_METHODS } from '../../lib/constants';
import { computeIncludedVat } from '../../lib/pricing';
import { queryKeys } from '../../lib/queryKeys';
import { usePageSeo } from '../../lib/seo';
import { formatDateTime, formatPhone, getLocalized } from '../../lib/utils';
import { api } from '../../services/apiClient';
import type { Locale } from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';

export function InvoicePage() {
  const { t } = useTranslation();
  const { orderId = '' } = useParams();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const lang = useUiStore((s) => s.lang) as Locale;
  const user = useAuthStore((s) => s.user);
  const { data: settings } = useStoreSettings();
  const { brandName, legalName, taxId } = useSiteBrand();

  const routeState = location.state as { phone?: string } | null;
  const phone = routeState?.phone ?? searchParams.get('phone') ?? undefined;
  const isStaff = Boolean(user && (user.role === 'admin' || user.role === 'manager'));

  const orderQuery = useQuery({
    queryKey: phone
      ? queryKeys.trackOrder(orderId, phone)
      : isStaff
        ? queryKeys.admin.order(orderId)
        : queryKeys.myOrder(user?.id, orderId),
    queryFn: async () => {
      if (phone) {
        return api.getOrder(orderId, phone);
      }
      if (isStaff) {
        try {
          return await api.adminGetOrder(orderId);
        } catch {
          return api.getMyOrder(orderId);
        }
      }
      return api.getMyOrder(orderId);
    },
    enabled: Boolean(orderId && (phone || user)),
    retry: false,
  });

  const order = orderQuery.data ?? null;
  const loading = orderQuery.isLoading;
  const error = !orderId || (!phone && !user) || orderQuery.isError;

  // Frozen at placement, so later setting changes never rewrite this invoice.
  const promisedLabel = usePromisedLabel(
    order?.promisedMinDate && order?.promisedMaxDate
      ? {
          minDate: order.promisedMinDate,
          maxDate: order.promisedMaxDate,
          mode: order.promisedMode,
        }
      : null,
  );

  usePageSeo({
    title: orderId ? `${t('checkoutExtra.invoiceTitle')} ${orderId}` : '',
    description: t('pages.homeSeoDesc'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  if (loading) {
    return (
      <div className="flex h-80 items-center justify-center">
        <SparkSpinner size={32} />
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="mx-auto max-w-md space-y-5 py-12 text-center">
        <div className="mx-auto flex size-14 items-center justify-center rounded-full border border-status-danger/25 bg-status-danger/10 text-status-danger">
          <AlertCircle className="size-7" strokeWidth={1.75} />
        </div>
        <h1 className="font-heading text-h2 font-extrabold tracking-[-0.025em] text-ink">
          {t('order.notFound')}
        </h1>
        <Button nativeButton={false} render={<Link to="/track-order" />}>
          {t('order.track.title')}
        </Button>
      </div>
    );
  }

  const regions =
    settings?.regions && settings.regions.length > 0 ? settings.regions : REGIONS;
  const regionObj = regions.find((r) => r.id === order.shipping.region);
  const paymentObj = PAYMENT_METHODS.find((m) => m.id === order.payment);
  const paymentStatusObj = PAYMENT_STATUSES[order.paymentStatus ?? 'unpaid'];
  const shippingObj = SHIPPING_METHODS.find((m) => m.id === order.shipping.method);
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
    <div className="mx-auto max-w-3xl space-y-6 py-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <Button
          variant="secondary"
          nativeButton={false}
          render={
            <Link
              to={
                phone
                  ? `/order-confirmation/${order.id}?phone=${encodeURIComponent(phone)}`
                  : user
                    ? `/account/orders/${order.id}`
                    : `/track-order?orderId=${order.id}`
              }
            />
          }
        >
          <ArrowLeft className="size-4" strokeWidth={1.75} />
          <span>{t('common.previous')}</span>
        </Button>

        <Button type="button" onClick={() => window.print()}>
          <Printer className="size-4" strokeWidth={1.75} />
          <span>{t('checkoutExtra.invoicePrint')}</span>
        </Button>
      </div>

      <article className="space-y-6 rounded-hero border border-border-subtle bg-surface p-4 shadow-1 sm:p-10 print:border-none print:p-0 print:shadow-none">
        <header className="flex flex-col justify-between gap-4 border-b border-border-subtle pb-6 sm:flex-row sm:items-start">
          <div className="space-y-1">
            <p className="font-heading text-price-lg font-extrabold tracking-tight text-ink">
              {brandName}
            </p>
            <p className="text-small text-ink-muted">
              {[legalName, getLocalized(settings?.address ?? '', lang)]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {taxId && (
              <p className="text-caption text-ink-muted">
                {t('checkoutExtra.invoiceTaxId')}:{' '}
                <span className="tabular-nums">{taxId}</span>
              </p>
            )}
            {(settings?.contactPhone || settings?.contactEmail) && (
              <p className="text-caption text-ink-muted">
                {[
                  settings?.contactPhone ? formatPhone(settings.contactPhone) : '',
                  settings?.contactEmail ?? '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
          </div>
          <div className="space-y-1 sm:text-right">
            <h1 className="text-overline font-bold text-ink uppercase">
              {t('checkoutExtra.invoiceTitle')}
            </h1>
            <p className="font-mono text-h4 font-semibold text-ink tabular-nums">
              {order.id}
            </p>
            <p className="text-caption text-ink-muted tabular-nums">
              {formatDateTime(order.createdAt, lang)}
            </p>
          </div>
        </header>

        <div className="grid grid-cols-1 gap-6 border-b border-border-subtle pb-6 sm:grid-cols-2">
          <div className="space-y-1 text-small">
            <p className="font-heading text-overline text-ink-muted uppercase">
              {t('checkout.shipping')}
            </p>
            <p className="font-semibold text-ink">{order.customer.name}</p>
            <p className="text-ink-muted">
              {formatPhone(order.customer.phone)}
            </p>
            {order.customer.email && (
              <p className="text-ink-muted">{order.customer.email}</p>
            )}
            <p className="text-ink-muted">
              {regionObj ? getLocalized(regionObj.name, lang) : order.shipping.region},{' '}
              {order.shipping.city}
            </p>
            <p className="text-ink">
              {structuredAddress || order.shipping.address}
            </p>
            {order.shipping.notes && (
              <p className="text-caption text-ink-muted">{order.shipping.notes}</p>
            )}
            {promisedLabel && (
              <div
                data-testid="invoice-promised-delivery"
                className="space-y-1 pt-1"
              >
                <p className="font-semibold text-ink">
                  {t('delivery.order.promisedTitle')}: {promisedLabel}
                </p>
                <PromisedDates
                  minDate={order.promisedMinDate}
                  maxDate={order.promisedMaxDate}
                />
              </div>
            )}
          </div>

          <div className="space-y-2 text-small sm:text-right">
            <p className="font-heading text-overline text-ink-muted uppercase">
              {t('checkout.paymentMethodLabel')}
            </p>
            <p className="font-semibold text-ink">
              {paymentObj ? getLocalized(paymentObj.label, lang) : order.payment}
            </p>
            <div className="flex flex-wrap items-center gap-2 text-ink-muted sm:justify-end">
              <span>{t('checkoutExtra.paymentStatusLabel')}:</span>
              <StatusPill
                tone={getPaymentStatusTone(order.paymentStatus)}
                className="print:border-none print:px-0 print:py-0"
              >
                {getLocalized(paymentStatusObj.label, lang)}
              </StatusPill>
            </div>
            <p className="pt-2 text-ink-muted">
              {shippingObj
                ? getLocalized(shippingObj.label, lang)
                : order.shipping.method}
            </p>
          </div>
        </div>

        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <table className="w-full min-w-[460px] border-collapse text-left text-small">
            <thead>
              <tr className="border-b border-border-subtle text-caption font-semibold text-ink-muted uppercase">
                <th className="py-3 pr-4">{t('admin.orders.columns.items')}</th>
                <th className="px-3 py-3 text-right">{t('product.qty')}</th>
                <th className="px-3 py-3 text-right">
                  {t('admin.products.columns.price')}
                </th>
                <th className="py-3 pl-3 text-right">
                  {t('checkout.summary.total')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {order.items.map((item) => (
                <tr key={`${item.productId}::${item.variantId ?? ''}`}>
                  <td className="py-3 pr-4">
                    <p className="font-medium text-ink">
                      {getLocalized(item.name, lang)}
                    </p>
                    {item.variantLabel && (
                      <p className="text-caption text-ink-muted">
                        {getLocalized(item.variantLabel, lang)}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    {item.qty}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    <Money amount={item.price} />
                  </td>
                  <td className="py-3 pl-3 text-right font-semibold tabular-nums">
                    <Money amount={item.price * item.qty} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <footer className="space-y-2 border-t border-border-subtle pt-5 text-small sm:ml-auto sm:max-w-xs">
          <div className="flex justify-between text-ink-muted">
            <span>{t('checkout.summary.subtotal')}</span>
            <Money amount={order.subtotal} className="font-medium text-ink" />
          </div>
          {order.discount > 0 && (
            <div className="flex justify-between text-emerald-800">
              <span>{t('checkout.summary.discount')}</span>
              <span className="font-medium">
                - <Money amount={order.discount} />
              </span>
            </div>
          )}
          <div className="flex justify-between text-ink-muted">
            <span>{t('checkout.summary.shipping')}</span>
            <span className="font-medium text-ink">
              {order.shipping.cost === 0 ? (
                t('checkout.summary.free')
              ) : (
                <Money amount={order.shipping.cost} />
              )}
            </span>
          </div>
          <div className="flex items-baseline justify-between border-t border-border-subtle pt-3">
            <span className="text-small font-semibold text-ink-muted">{t('checkout.summary.total')}</span>
            <Money amount={order.total} className="text-price-lg text-ink" />
          </div>
          <div className="flex justify-between text-caption text-ink-muted">
            <span>{t('checkoutExtra.invoiceVatNote', { rate: vatRate })}</span>
            <Money amount={vatAmount} />
          </div>
        </footer>
      </article>
    </div>
  );
}
