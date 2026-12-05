import { useEffect, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, ArrowRight, Search, AlertCircle, Printer, FileText, Truck } from 'lucide-react';
import { api } from '../../services/apiClient';
import { PromisedDates } from '../../components/delivery/PromisedDates';
import { usePromisedLabel } from '../../hooks/useDelivery';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import {
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  SHIPPING_METHODS,
  REGIONS,
} from '../../lib/constants';
import { computeIncludedVat } from '../../lib/pricing';
import { scaleIn, useLumexVariants } from '../../lib/motion';
import { phoneSchema } from '../../lib/validation';
import { formatAmd, formatPhone, getLocalized } from '../../lib/utils';
import { usePageSeo } from '../../lib/seo';
import type { Locale, Order } from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { Money } from '../../components/common/Money';
import { SparkSpinner } from '../../components/common/SparkSpinner';
import { MessengerLinks } from '../../components/communication/MessengerLinks';

export function OrderConfirmationPage() {
  const { t } = useTranslation();
  const { orderId = '' } = useParams();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const lang = useUiStore((s) => s.lang) as Locale;
  const setContactContext = useUiStore((s) => s.setContactContext);
  const user = useAuthStore((s) => s.user);
  const checkVariants = useLumexVariants(scaleIn);

  const routeState = location.state as { phone?: string; priceChanged?: boolean } | null;
  const statePhone = routeState?.phone;
  const priceChanged = Boolean(routeState?.priceChanged);
  const queryPhone = searchParams.get('phone');
  const [phoneInput, setPhoneInput] = useState(statePhone || queryPhone || '');
  const [verifiedPhone, setVerifiedPhone] = useState(statePhone || queryPhone || '');

  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(Boolean(verifiedPhone || (user && orderId)));
  const [error, setError] = useState(false);
  const [phoneError, setPhoneError] = useState<string | null>(null);

  const { data: settings } = useStoreSettings();
  const regions =
    settings?.regions && settings.regions.length > 0 ? settings.regions : REGIONS;

  // Frozen at placement, so later setting changes never rewrite this order.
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
    title: orderId
      ? t('pages.orderSeoTitle', { id: orderId })
      : t('pages.orderSeoTitleFallback'),
    description: t('pages.homeSeoDesc'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  useEffect(() => {
    if (!orderId || (!verifiedPhone && !user)) {
      setLoading(false);
      return;
    }

    let isMounted = true;
    setLoading(true);
    setError(false);

    const request = verifiedPhone
      ? api.getOrder(orderId, verifiedPhone)
      : api.getMyOrder(orderId);

    request
      .then((res) => {
        if (isMounted) setOrder(res);
      })
      .catch(() => {
        if (isMounted) setError(true);
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [orderId, verifiedPhone, user]);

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

  const handlePhoneSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = phoneSchema.safeParse(phoneInput);
    if (!parsed.success) {
      setPhoneError(t('validation.phoneInvalid'));
      return;
    }
    setPhoneError(null);
    setVerifiedPhone(parsed.data);
  };

  if ((!verifiedPhone && !user) || error || (!loading && !order)) {
    return (
      <div className="mx-auto max-w-md space-y-6 py-12 text-center">
        <div className="mx-auto flex size-16 items-center justify-center rounded-full border border-status-danger/25 bg-status-danger/10 text-status-danger">
          <AlertCircle className="size-8" strokeWidth={1.75} />
        </div>
        <div className="space-y-2">
          <h1 className="font-heading text-h2 font-extrabold tracking-tight text-ink">
            {t('order.notFound')}
          </h1>
          <p className="text-small text-ink-muted">
            {t('order.confirmation.phonePrompt')}
          </p>
        </div>

        <form onSubmit={handlePhoneSubmit} className="space-y-4 rounded-card border border-border-subtle bg-surface p-6 text-left shadow-1">
          <div className="space-y-1.5">
            <Label htmlFor="conf-phone">{t('checkout.fields.phone')}</Label>
            <Input
              id="conf-phone"
              inputMode="tel"
              value={phoneInput}
              onChange={(e) => {
                setPhoneInput(e.target.value);
                if (phoneError) setPhoneError(null);
              }}
              placeholder="+374..."
            />
            {phoneError && <p className="text-caption text-status-danger">{phoneError}</p>}
          </div>
          <Button type="submit" className="w-full font-semibold">
            {t('order.confirmation.phoneSubmit')}
          </Button>
        </form>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <SparkSpinner size={32} />
      </div>
    );
  }

  if (!order) return null;

  const statusConfig = ORDER_STATUSES[order.status] || ORDER_STATUSES.new;
  const paymentStatusCfg = PAYMENT_STATUSES[order.paymentStatus ?? 'unpaid'];
  const shippingMethodObj = SHIPPING_METHODS.find((m) => m.id === order.shipping.method);
  const paymentMethodObj = PAYMENT_METHODS.find((p) => p.id === order.payment);
  const regionObj = regions.find((r) => r.id === order.shipping.region);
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
    <div className="mx-auto max-w-3xl space-y-8 py-6">
      <div className="no-print">
        <Breadcrumbs
          items={[
            { label: t('common.breadcrumbHome'), to: '/' },
            { label: t('order.confirmation.title') },
          ]}
        />
      </div>

      <div className="space-y-6 rounded-hero border border-border-subtle bg-surface p-4 text-center shadow-2 sm:p-8 print:border-none print:p-0 print:shadow-none">
        <motion.div
          variants={checkVariants}
          initial="hidden"
          animate="visible"
          className="mx-auto flex size-16 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700"
        >
          <CheckCircle2 className="size-9" strokeWidth={1.75} />
        </motion.div>

        <div className="space-y-2">
          <h1 className="font-heading text-h2 font-extrabold tracking-tight text-ink sm:text-h1">
            {t('order.confirmation.title')}
          </h1>
          <p className="font-mono text-h4 font-semibold text-ink tabular-nums">
            {order.id}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-border-subtle bg-surface-muted px-3.5 py-1 text-caption font-semibold uppercase tracking-[0.06em] text-ink">
            <span className={`size-2 rounded-full ${order.status === 'delivered' ? 'bg-status-success' : 'bg-emerald-600'}`} />
            <span>{getLocalized(statusConfig.label, lang)}</span>
          </div>
          <div className={`inline-flex items-center rounded-full border px-3.5 py-1 text-caption font-semibold uppercase tracking-[0.06em] ${paymentStatusCfg.colorClass}`}>
            {getLocalized(paymentStatusCfg.label, lang)}
          </div>
        </div>

        {promisedLabel && (
          <div
            data-testid="order-promised-delivery"
            className="mx-auto inline-flex max-w-full flex-col items-center gap-0.5 rounded-control border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-center text-small font-semibold text-emerald-800"
          >
            <span className="inline-flex items-center gap-2">
              <Truck className="size-4 shrink-0" aria-hidden="true" />
              <span>
                {t('delivery.order.promisedTitle')}: {promisedLabel}
              </span>
            </span>
            <PromisedDates
              minDate={order.promisedMinDate}
              maxDate={order.promisedMaxDate}
              className="text-emerald-800/80"
            />
          </div>
        )}

        {user && (
          <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-card border border-emerald-200 bg-emerald-50 px-4 py-3 text-left text-small">
            <span className="font-medium text-ink">
              {t('orderConfirmation.inAccount')}
            </span>
            <Link
              to={`/account/orders/${order.id}`}
              className="inline-flex items-center gap-1 font-semibold text-emerald-800 underline decoration-emerald-600 underline-offset-4 hover:text-ink"
            >
              <span>{t('orderConfirmation.viewInAccount')}</span>
              <ArrowRight className="size-3.5" />
            </Link>
          </div>
        )}

        {priceChanged && (
          <div className="rounded-control border border-status-warning/35 bg-status-warning/10 p-3 text-left text-small text-ink">
            {t('checkout.errors.priceChanged')}
          </div>
        )}

        {order.couponRejected && (
          <div className="rounded-control border border-status-warning/35 bg-status-warning/10 p-3 text-left text-small text-ink">
            {t('toast.couponRejected')}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 border-t border-border-subtle pt-6 text-left md:grid-cols-2">
          <div className="space-y-2">
            <h2 className="font-heading text-h4 text-ink">
              {t('checkout.shipping')}
            </h2>
            <div className="space-y-1 text-small text-ink-muted">
              <p className="font-medium text-ink">
                {order.customer.name} ({formatPhone(order.customer.phone)})
              </p>
              <p>{regionObj ? getLocalized(regionObj.name, lang) : order.shipping.region}, {order.shipping.city}</p>
              <p>{structuredAddress || order.shipping.address}</p>
              {order.shipping.notes && (
                <p className="text-caption text-ink-muted">{order.shipping.notes}</p>
              )}
              <p className="pt-1 font-medium text-ink">
                {shippingMethodObj ? getLocalized(shippingMethodObj.label, lang) : order.shipping.method}
              </p>
              {order.shipping.eta && (
                <p className="text-caption text-ink-muted">
                  {t('checkoutExtra.etaLabel')}: {getLocalized(order.shipping.eta, lang)}
                </p>
              )}
              {promisedLabel && (
                <div
                  data-testid="order-promised-inline"
                  className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 pt-1 text-small font-semibold text-emerald-800"
                >
                  <Truck className="size-4 shrink-0" aria-hidden="true" />
                  <span>
                    {t('delivery.order.promisedTitle')}: {promisedLabel}
                  </span>
                  <PromisedDates
                    minDate={order.promisedMinDate}
                    maxDate={order.promisedMaxDate}
                    className="font-normal"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <h2 className="font-heading text-h4 text-ink">
              {t('checkout.paymentMethodLabel')}
            </h2>
            <div className="space-y-1 text-small text-ink-muted">
              <p className="font-medium text-ink">
                {paymentMethodObj ? getLocalized(paymentMethodObj.label, lang) : order.payment}
              </p>
              <p className="text-caption">
                {t('checkoutExtra.paymentStatusLabel')}:{' '}
                <span className="font-medium text-ink">
                  {getLocalized(paymentStatusCfg.label, lang)}
                </span>
              </p>
              {order.payment === 'bank_transfer' && (
                <p className="text-caption text-ink-muted">
                  {t('checkout.payment.transferNote')}
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-3 border-t border-border-subtle pt-6 text-left">
          <h2 className="font-heading text-h4 text-ink">
            {t('cart.title')}
          </h2>
          <div className="divide-y divide-border-subtle">
            {order.items.map((item) => (
              <div
                key={`${item.productId}::${item.variantId ?? ''}`}
                className="flex items-start justify-between gap-3 py-3 text-small"
              >
                <div className="min-w-0 flex-1">
                  <p className="break-words font-medium text-ink">{getLocalized(item.name, lang)}</p>
                  {item.variantLabel && (
                    <p className="text-caption text-ink-muted">
                      {getLocalized(item.variantLabel, lang)}
                    </p>
                  )}
                  <p className="text-caption text-ink-muted tabular-nums">x{item.qty} · <Money amount={item.price} /></p>
                </div>
                <Money amount={item.price * item.qty} className="shrink-0 font-semibold text-ink tabular-nums" />
              </div>
            ))}
          </div>

          <div className="space-y-2 border-t border-border-subtle pt-4 text-small">
            <div className="flex justify-between text-ink-muted">
              <span>{t('cart.subtotal')}</span>
              <span className="font-medium text-ink"><Money amount={order.subtotal} /></span>
            </div>
            {order.discount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>{t('checkout.summary.discount')}</span>
                <span className="font-medium">- <Money amount={order.discount} /></span>
              </div>
            )}
            <div className="flex justify-between text-ink-muted">
              <span>{t('checkout.summary.shipping')}</span>
              <span className="font-medium text-ink">
                {order.shipping.cost === 0 ? t('checkout.summary.free') : <Money amount={order.shipping.cost} />}
              </span>
            </div>
            <div className="flex items-baseline justify-between border-t border-border-subtle pt-4">
              <span className="text-small font-semibold text-ink-muted">{t('checkout.summary.total')}</span>
              <span className="text-price-lg text-ink"><Money amount={order.total} /></span>
            </div>
            <p className="text-caption text-ink-muted">
              {t('cartExtra.vatIncludedNotice', {
                rate: vatRate,
                amount: formatAmd(vatAmount),
              })}
            </p>
          </div>
        </div>

        <div className="no-print rounded-card border border-border-subtle bg-surface-muted/60 p-4 text-left">
          <MessengerLinks
            context={{ type: 'order', orderId: order.id }}
            title={t('comm.messengers.askOrderTitle')}
            showCallUs={false}
            variant="pills"
          />
        </div>

        <div className="no-print flex flex-col gap-2.5 border-t border-border-subtle pt-6 sm:flex-row sm:flex-wrap sm:items-center sm:justify-center sm:gap-3">
          <Button
            type="button"
            variant="secondary"
            onClick={() => window.print()}
            className="w-full sm:w-auto"
          >
            <Printer className="size-4" strokeWidth={1.75} />
            <span>{t('admin.orders.detail.print')}</span>
          </Button>
          <Button
            variant="secondary"
            nativeButton={false}
            className="w-full sm:w-auto"
            render={
              <Link
                to={`/invoice/${order.id}?phone=${encodeURIComponent(order.customer.phone)}`}
              />
            }
          >
            <FileText className="size-4" strokeWidth={1.75} />
            <span>{t('checkoutExtra.invoicePrint')}</span>
          </Button>
          <Button
            variant="secondary"
            nativeButton={false}
            className="w-full sm:w-auto"
            render={
              <Link
                to={`/track-order?orderId=${order.id}&phone=${encodeURIComponent(order.customer.phone)}`}
              />
            }
          >
            <Search className="size-4" strokeWidth={1.75} />
            <span>{t('order.confirmation.track')}</span>
          </Button>
          <Button nativeButton={false} className="w-full sm:w-auto" render={<Link to="/" />}>
            <span>{t('common.backHome')}</span>
            <ArrowRight className="size-4" strokeWidth={1.75} />
          </Button>
        </div>
      </div>
    </div>
  );
}
