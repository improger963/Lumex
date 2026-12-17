import { useEffect, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, ArrowRight, Search, AlertCircle, Printer, FileText, Truck, RotateCcw, XCircle } from 'lucide-react';
import { api } from '../../services/apiClient';
import { PromisedDates } from '../../components/delivery/PromisedDates';
import { usePromisedLabel } from '../../hooks/useDelivery';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import {
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  SHIPPING_METHODS,
  REGIONS,
} from '../../lib/constants';
import { StatusBadge } from '../../components/admin/StatusBadge';
import { StatusPill, getPaymentStatusTone } from '../../components/admin/StatusPill';
import { computeIncludedVat } from '../../lib/pricing';
import { LUMEX_SPRING, scaleIn, useLumexReducedMotion, useLumexVariants } from '../../lib/motion';
import { queryKeys } from '../../lib/queryKeys';
import { phoneSchema } from '../../lib/validation';
import { cn, formatAmd, formatPhone, getLocalized } from '../../lib/utils';
import { usePageSeo } from '../../lib/seo';
import type { Locale } from '../../services/types';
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
  const prefersReduced = useLumexReducedMotion();
  const checkVariants = useLumexVariants(scaleIn);

  const routeState = location.state as { phone?: string; priceChanged?: boolean; trackingToken?: string | null } | null;
  // Backend mode verifies a guest with the scoped tracking token minted at
  // placement; the demo keeps its phone check. The two are never mixed.
  const backend = api.commerceApi.isBackend();
  const statePhone = backend ? routeState?.trackingToken ?? undefined : routeState?.phone;
  const priceChanged = Boolean(routeState?.priceChanged);
  const queryPhone = searchParams.get(backend ? 'token' : 'phone');
  const [phoneInput, setPhoneInput] = useState(statePhone || queryPhone || '');
  const [verifiedPhone, setVerifiedPhone] = useState(statePhone || queryPhone || '');
  const [phoneError, setPhoneError] = useState<string | null>(null);

  const { data: settings } = useStoreSettings();
  const regions =
    settings?.regions && settings.regions.length > 0 ? settings.regions : REGIONS;

  const orderQuery = useQuery({
    queryKey: verifiedPhone
      ? queryKeys.trackOrder(orderId, verifiedPhone)
      : queryKeys.myOrder(user?.id, orderId),
    queryFn: () =>
      verifiedPhone ? api.getOrder(orderId, verifiedPhone) : api.getMyOrder(orderId),
    enabled: Boolean(orderId && (verifiedPhone || user)),
    retry: false,
  });

  const order = orderQuery.data ?? null;
  const loading = orderQuery.isLoading;
  const error = orderQuery.isError;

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
    if (backend) {
      const token = phoneInput.trim();
      if (!token) {
        setPhoneError(t('validation.required'));
        return;
      }
      setPhoneError(null);
      setVerifiedPhone(token);
      return;
    }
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
        <div className="mx-auto flex size-16 items-center justify-center text-status-danger">
          <AlertCircle className="size-10" strokeWidth={1.75} aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <h1 className="font-heading text-h2 font-extrabold tracking-tight text-ink">
            {t('order.notFound')}
          </h1>
          <p className="text-small text-ink-muted">
            {t('order.confirmation.phonePrompt')}
          </p>
        </div>

        <form onSubmit={handlePhoneSubmit} className="lumex-purchase-form space-y-4 rounded-card border border-border-subtle bg-surface p-4 text-left shadow-1 sm:p-6">
          <div className="space-y-2">
            <Label htmlFor="conf-phone">{t(backend ? 'order.confirmation.tokenLabel' : 'checkout.fields.phone')}</Label>
            <Input
              id="conf-phone"
              type={backend ? 'text' : 'tel'}
              inputMode={backend ? 'text' : 'tel'}
              autoComplete={backend ? 'off' : 'tel'}
              aria-invalid={Boolean(phoneError)}
              aria-describedby={phoneError ? 'conf-phone-error' : undefined}
              value={phoneInput}
              onChange={(e) => {
                setPhoneInput(e.target.value);
                if (phoneError) setPhoneError(null);
              }}
              placeholder={backend ? undefined : t('purchase.phonePlaceholder')}
            />
            {phoneError && <p id="conf-phone-error" role="alert" className="text-small text-status-danger">{phoneError}</p>}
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

  const closedOrder = order.status === 'cancelled' || order.status === 'returned';
  const ConfirmationIcon = order.status === 'cancelled' ? XCircle : order.status === 'returned' ? RotateCcw : CheckCircle2;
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
    <div className="mx-auto min-w-0 max-w-3xl space-y-5 py-4 [&_button]:min-h-11">
      <div className="no-print">
        <Breadcrumbs
          items={[
            { label: t('common.breadcrumbHome'), to: '/' },
            { label: t(closedOrder ? `order.status.${order.status}` : 'order.confirmation.title') },
          ]}
        />
      </div>

      <div className="space-y-6 rounded-dialog border border-border-default border-t-2 border-t-lime-400 bg-surface p-5 text-center shadow-1 sm:p-8 print:border-none print:p-0 print:shadow-none">
        <motion.div
          variants={checkVariants}
          initial={prefersReduced ? false : 'hidden'}
          animate="visible"
          transition={prefersReduced ? { duration: 0 } : LUMEX_SPRING.gentle}
          className={cn('mx-auto flex size-14 items-center justify-center', closedOrder ? 'text-ink-muted' : 'text-status-success')}
        >
          <ConfirmationIcon className="size-10" strokeWidth={1.75} aria-hidden="true" />
        </motion.div>

        <div className="space-y-2">
          <h1 className="font-heading text-h1 font-bold text-ink">
            {t(closedOrder ? `order.status.${order.status}` : 'order.confirmation.title')}
          </h1>
          <p className="text-small text-ink-muted">{t('purchase.orderNumber')}</p>
          <p className="break-all font-mono text-h4 font-semibold text-ink tabular-nums">
            {order.id}
          </p>
        </div>

        <div aria-live="polite" className="flex flex-wrap items-center justify-center gap-2">
          <StatusBadge status={order.status} dot />
          <StatusPill tone={getPaymentStatusTone(order.paymentStatus)}>
            {getLocalized(paymentStatusCfg.label, lang)}
          </StatusPill>
        </div>

        <p className="text-small text-ink-muted">
          {t(!closedOrder && (order.paymentStatus ?? 'unpaid') === 'unpaid' ? 'purchase.createdNotPaid' : 'purchase.storedStatus')}
        </p>
        {backend && !user && verifiedPhone && (
          <div data-testid="order-tracking-token" className="rounded-control border border-border-subtle bg-surface-muted p-3 text-left text-caption text-ink-muted">
            <p>{t('order.confirmation.tokenNotice')}</p>
            <p className="mt-1 break-all font-mono text-small font-semibold text-ink">
              {t('order.confirmation.tokenLabel')}: {verifiedPhone}
            </p>
          </div>
        )}
        {!backend && paymentMethodObj?.isOnline && <p className="rounded-control border border-border-subtle bg-surface-muted p-3 text-left text-caption text-ink-muted">{t('purchase.demoDescription')}</p>}

        {promisedLabel && !closedOrder && (
          <div
            data-testid="order-promised-delivery"
            className="mx-auto inline-flex max-w-full flex-col items-center gap-1 border-y border-border-default px-4 py-4 text-center text-small font-semibold text-ink"
          >
            <span data-testid="order-promised-inline" className="inline-flex items-center gap-2">
              <Truck className="size-5 shrink-0" aria-hidden="true" />
              <span>
                {t(order.promisedAdjustedAt ? 'delivery.order.promisedAdjusted' : 'delivery.order.promisedTitle')}: {promisedLabel}
              </span>
            </span>
            <PromisedDates
              minDate={order.promisedMinDate}
              maxDate={order.promisedMaxDate}
              className="text-lime-700"
            />
          </div>
        )}

        {user && (
          <div className="no-print flex flex-wrap items-center justify-between gap-2 border-y border-border-default py-3 text-left text-small">
            <span className="font-medium text-ink">
              {t('orderConfirmation.inAccount')}
            </span>
            <Link
              to={`/account/orders/${order.id}`}
              className="inline-flex min-h-11 items-center gap-2 font-semibold text-lime-700 underline decoration-lime-700 underline-offset-4 hover:text-ink"
            >
              <span>{t('orderConfirmation.viewInAccount')}</span>
              <ArrowRight className="size-4" aria-hidden="true" />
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
            {t('purchase.summaryTitle')}
          </h2>
          <p className="text-caption text-ink-muted">{t('cart.itemsCount', { count: order.items.reduce((count, item) => count + item.qty, 0) })}</p>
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
                  <p className="text-caption text-ink-muted tabular-nums">{t('cart.qtyTimes', { count: item.qty })} · <Money amount={item.price} /></p>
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
              <div className="flex justify-between text-lime-700">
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
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border-subtle pt-4">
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

        <div className="no-print border-t border-border-default pt-5 text-left">
          <MessengerLinks
            context={{ type: 'order', orderId: order.id }}
            title={t('comm.messengers.askOrderTitle')}
            showCallUs={false}
            variant="pills"
          />
        </div>

        <div className="no-print flex flex-col gap-3 border-t border-border-subtle pt-6 sm:flex-row sm:flex-wrap sm:items-center sm:justify-center">
          <Button
            type="button"
            variant="secondary"
            onClick={() => window.print()}
            className="h-auto min-h-11 w-full whitespace-normal py-3 sm:w-auto [&_svg]:size-5"
          >
            <Printer className="size-5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t('admin.orders.detail.print')}</span>
          </Button>
          <Button
            variant="secondary"
            nativeButton={false}
            className="h-auto min-h-11 w-full whitespace-normal py-3 sm:w-auto [&_svg]:size-5"
            render={
              <Link
                to={`/invoice/${order.id}?phone=${encodeURIComponent(order.customer.phone)}`}
              />
            }
          >
            <FileText className="size-5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t('checkoutExtra.invoicePrint')}</span>
          </Button>
          <Button
            variant="secondary"
            nativeButton={false}
            className="h-auto min-h-11 w-full whitespace-normal py-3 sm:w-auto [&_svg]:size-5"
            render={
              <Link
                to={
                  backend
                    ? `/track-order?orderId=${order.id}${verifiedPhone ? `&token=${encodeURIComponent(verifiedPhone)}` : ''}`
                    : `/track-order?orderId=${order.id}&phone=${encodeURIComponent(order.customer.phone)}`
                }
              />
            }
          >
            <Search className="size-5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t('order.confirmation.track')}</span>
          </Button>
          <Button nativeButton={false} className="h-auto min-h-12 w-full whitespace-normal py-3 sm:w-auto [&_svg]:size-6" render={<Link to="/catalog" />}>
            <span>{t('cart.continue')}</span>
            <ArrowRight className="size-6" strokeWidth={1.75} aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  );
}
