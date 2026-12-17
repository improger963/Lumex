import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { FileText, Search, Truck } from 'lucide-react';
import { useTrackOrder } from '../../hooks/useOrders';
import { api } from '../../services/apiClient';
import { PromisedDates } from '../../components/delivery/PromisedDates';
import { usePromisedLabel } from '../../hooks/useDelivery';
import { PAYMENT_METHODS, PAYMENT_STATUSES, SHIPPING_METHODS } from '../../lib/constants';
import { phoneSchema } from '../../lib/validation';
import { cn, formatDateTime, formatPhone, getLocalized } from '../../lib/utils';
import { usePageSeo } from '../../lib/seo';
import type { Locale, OrderStatus, PaymentStatus } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { StatusBadge } from '../../components/admin/StatusBadge';
import { StatusPill, getPaymentStatusTone } from '../../components/admin/StatusPill';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { Money } from '../../components/common/Money';
import { PresenceFade } from '../../components/common/MotionPrimitives';
import { MessengerLinks } from '../../components/communication/MessengerLinks';
import { OrderTimeline } from '../../components/order/OrderTimeline';

export function TrackOrderPage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const lang = useUiStore((s) => s.lang) as Locale;
  const setContactContext = useUiStore((s) => s.setContactContext);

  // Backend mode looks a guest order up by its scoped tracking token (issued at
  // placement); the demo keeps the phone check. The secret field swaps, the
  // approved layout does not.
  const backend = api.commerceApi.isBackend();
  const secretParam = backend ? 'token' : 'phone';
  const checkSecret = (value: string) =>
    backend
      ? value.length > 0
        ? ({ success: true, data: value } as const)
        : ({ success: false } as const)
      : phoneSchema.safeParse(value);

  const initialOrderId = (searchParams.get('orderId') || '').trim().toUpperCase();
  const initialPhone = (searchParams.get(secretParam) || '').trim();
  const initialPhoneCheck = initialPhone ? checkSecret(initialPhone) : null;

  const [orderIdInput, setOrderIdInput] = useState(initialOrderId);
  const [phoneInput, setPhoneInput] = useState(initialPhone);
  const [validationError, setValidationError] = useState<string | null>(
    initialOrderId && initialPhone && initialPhoneCheck && !initialPhoneCheck.success
      ? t('validation.phoneInvalid')
      : null,
  );

  const activeOrderId =
    initialOrderId && initialPhoneCheck?.success ? initialOrderId : '';
  const activePhone =
    initialOrderId && initialPhoneCheck?.success ? initialPhoneCheck.data : '';

  const trackQuery = useTrackOrder(activeOrderId, activePhone);
  const order = trackQuery.data ?? null;
  const loading = trackQuery.isLoading || trackQuery.isFetching;
  const error =
    validationError ?? (trackQuery.isError ? t('order.notFound') : null);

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
    title: t('nav.trackOrder'),
    description: t('pages.homeSeoDesc'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  useEffect(() => {
    setOrderIdInput(initialOrderId);
    setPhoneInput(initialPhone);
    if (initialOrderId && initialPhone && initialPhoneCheck && !initialPhoneCheck.success) {
      setValidationError(t('validation.phoneInvalid'));
    } else {
      setValidationError(null);
    }
  }, [initialOrderId, initialPhone, t]);

  const [liveUpdated, setLiveUpdated] = useState(false);
  const prevStatusRef = useRef<{
    id: string;
    status: OrderStatus;
    paymentStatus: PaymentStatus;
  } | null>(null);

  useEffect(() => {
    if (!order) {
      setContactContext({ type: 'generic' });
      prevStatusRef.current = null;
      return;
    }
    setContactContext({ type: 'order', orderId: order.id });
    const prev = prevStatusRef.current;
    if (
      prev &&
      prev.id === order.id &&
      (prev.status !== order.status || prev.paymentStatus !== order.paymentStatus)
    ) {
      setLiveUpdated(true);
      const timer = window.setTimeout(() => setLiveUpdated(false), 4500);
      prevStatusRef.current = {
        id: order.id,
        status: order.status,
        paymentStatus: order.paymentStatus,
      };
      return () => {
        window.clearTimeout(timer);
        setContactContext({ type: 'generic' });
      };
    }
    prevStatusRef.current = {
      id: order.id,
      status: order.status,
      paymentStatus: order.paymentStatus,
    };
    return () => {
      setContactContext({ type: 'generic' });
    };
  }, [order, setContactContext]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const id = orderIdInput.trim().toUpperCase();
    const ph = phoneInput.trim();
    if (!id || !ph) return;
    const parsedPhone = checkSecret(ph);
    if (!parsedPhone.success) {
      setValidationError(t(backend ? 'validation.required' : 'validation.phoneInvalid'));
      return;
    }
    setValidationError(null);
    if (id === activeOrderId && parsedPhone.data === activePhone) {
      void trackQuery.refetch();
    } else {
      setSearchParams({ orderId: id, [secretParam]: parsedPhone.data });
    }
  };

  const paymentMethodMeta = order
    ? PAYMENT_METHODS.find((m) => m.id === order.payment)
    : undefined;
  const paymentStatusMeta = order
    ? PAYMENT_STATUSES[order.paymentStatus]
    : undefined;

  return (
    <div className="lumex-purchase-form mx-auto min-w-0 max-w-3xl space-y-5 py-4">
      <Breadcrumbs
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: t('nav.trackOrder') },
        ]}
      />

      <div className="space-y-2 border-b border-border-subtle pb-5">
        <h1 className="font-heading text-h1 font-bold text-ink">
          {t('order.track.title')}
        </h1>
        <p className="text-body text-ink-muted">
          {t(backend ? 'order.track.tokenSubtitle' : 'order.track.subtitle')}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 rounded-card border border-border-default border-t-2 border-t-lime-400 bg-surface-muted p-4 sm:p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FieldWrapper label={t('order.track.idLabel')} htmlFor="track-id">
            <Input
              id="track-id"
              value={orderIdInput}
              onChange={(e) => setOrderIdInput(e.target.value)}
              placeholder={t('purchase.orderPlaceholder')}
              autoComplete="off"
              spellCheck={false}
              aria-describedby={error ? 'track-error' : undefined}
              required
              className="font-mono uppercase"
            />
          </FieldWrapper>
          <FieldWrapper label={t(backend ? 'order.track.tokenLabel' : 'checkout.fields.phone')} htmlFor="track-phone">
            <Input
              id="track-phone"
              type={backend ? 'text' : 'tel'}
              inputMode={backend ? 'text' : 'tel'}
              autoComplete={backend ? 'off' : 'tel'}
              aria-invalid={Boolean(validationError)}
              aria-describedby={error ? 'track-error' : undefined}
              value={phoneInput}
              onChange={(e) => {
                setPhoneInput(e.target.value);
                setValidationError(null);
              }}
              placeholder={backend ? undefined : t('purchase.phonePlaceholder')}
              spellCheck={backend ? false : undefined}
              required
            />
          </FieldWrapper>
        </div>

        <PresenceFade show={Boolean(error)} itemKey="track-error">
          {error && (
            <div id="track-error" role="alert" className="rounded-control border border-status-danger/30 bg-status-danger/10 p-3 text-small text-status-danger">
              {error}
            </div>
          )}
        </PresenceFade>

        <Button
          type="submit"
          loading={loading}
          className="h-auto min-h-12 w-full whitespace-normal py-3 font-semibold [&_svg]:size-6"
        >
          <Search className="size-6" strokeWidth={1.75} aria-hidden="true" />
          <span>{t('order.track.submit')}</span>
        </Button>
      </form>

      {order && (
        <div
          className={cn(
            'min-w-0 space-y-6 rounded-card border bg-surface p-4 transition-colors duration-(--motion-hover) motion-reduce:transition-none sm:p-6',
            liveUpdated ? 'border-lime-600 ring-2 ring-lime-600/20' : 'border-border-subtle',
          )}
        >
          <div className="flex flex-col items-start justify-between gap-4 border-b border-border-subtle pb-6 sm:flex-row sm:items-center">
            <div>
              <p className="text-caption text-ink-muted">{t('purchase.orderNumber')}</p>
              <h2 className="break-all font-mono text-h4 font-bold text-ink tabular-nums">{order.id}</h2>
              <p className="text-caption text-ink-muted tabular-nums">
                {formatDateTime(order.createdAt, lang)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <PresenceFade
                show={liveUpdated}
                itemKey="order-live-updated"
                className="inline-flex"
              >
                <StatusPill
                  tone="lime"
                  dot
                  data-testid="order-live-updated-badge"
                  className="text-micro"
                >
                  {t('realtimeUi.updatedJustNow')}
                </StatusPill>
              </PresenceFade>
              <StatusBadge status={order.status} dot />
            </div>
          </div>

          {promisedLabel && order.status !== 'cancelled' && order.status !== 'returned' && (
            <div
              data-testid="track-order-promised-delivery"
              className={cn(
                'inline-flex max-w-full flex-col items-center gap-1 rounded-control border px-4 py-2 text-center text-small font-semibold',
                order.promisedAdjustedAt
                  ? 'border-status-warning/40 bg-status-warning/10 text-lumex-warning-text'
                  : 'border-border-default bg-surface-muted text-ink',
              )}
            >
              <span className="inline-flex items-center gap-2">
                <Truck className="size-4 shrink-0" aria-hidden="true" />
                <span>
                  {t(
                    order.promisedAdjustedAt
                      ? 'delivery.order.promisedAdjusted'
                      : 'delivery.order.promisedTitle',
                  )}
                  : {promisedLabel}
                </span>
              </span>
              <PromisedDates
                minDate={order.promisedMinDate}
                maxDate={order.promisedMaxDate}
                className="font-normal text-current"
              />
            </div>
          )}

          <OrderTimeline
            status={order.status}
            note={order.note}
            history={order.statusHistory}
          />

          <div className="grid grid-cols-1 gap-6 border-t border-border-subtle pt-6 text-small md:grid-cols-2">
            <div className="space-y-1">
              <p className="font-semibold text-ink">{t('checkout.shipping')}</p>
              <p className="text-ink-muted">
                {order.customer.name} ({formatPhone(order.customer.phone)})
              </p>
              <p className="break-words text-ink-muted">{order.shipping.city}, {order.shipping.address}</p>
              <p className="text-ink-muted">{getLocalized(SHIPPING_METHODS.find((method) => method.id === order.shipping.method)?.label ?? order.shipping.method, lang)}</p>
              {order.shipping.notes && <p className="break-words text-caption text-ink-muted">{order.shipping.notes}</p>}
            </div>
            <div className="space-y-2">
              <p className="font-semibold text-ink">{t('checkout.paymentMethodLabel')}</p>
              <p className="text-ink-muted">
                {paymentMethodMeta
                  ? getLocalized(paymentMethodMeta.label, lang)
                  : order.payment}
              </p>
              {paymentMethodMeta?.isOnline && <p className="text-caption text-ink-muted">{t('purchase.demoLabel')}</p>}
              {paymentStatusMeta && (
                <div className="flex flex-wrap items-center gap-2 text-caption text-ink-muted">
                  <span>{t('checkoutExtra.paymentStatusLabel')}:</span>
                  <StatusPill tone={getPaymentStatusTone(order.paymentStatus)}>
                    {getLocalized(paymentStatusMeta.label, lang)}
                  </StatusPill>
                </div>
              )}
            </div>
          </div>

          <section className="space-y-3 border-t border-border-subtle pt-5" aria-labelledby="track-summary-title">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 id="track-summary-title" className="font-heading text-h4 text-ink">{t('purchase.summaryTitle')}</h3>
              <span className="text-caption text-ink-muted">{t('cart.itemsCount', { count: order.items.reduce((count, item) => count + item.qty, 0) })}</span>
            </div>
            <ul className="divide-y divide-border-subtle">
              {order.items.map((item) => (
                <li key={`${item.productId}::${item.variantId ?? ''}`} className="flex items-start justify-between gap-3 py-3 text-small">
                  <div className="min-w-0 space-y-1">
                    <p className="break-words font-medium text-ink">{getLocalized(item.name, lang)}</p>
                    {item.variantLabel && <p className="text-caption text-ink-muted">{getLocalized(item.variantLabel, lang)}</p>}
                    <p className="text-caption text-ink-muted">{t('cart.qtyTimes', { count: item.qty })} · <Money amount={item.price} /></p>
                  </div>
                  <Money amount={item.price * item.qty} className="shrink-0 font-semibold text-ink" />
                </li>
              ))}
            </ul>
            <dl className="space-y-2 border-t border-border-subtle pt-4 text-small">
              <div className="flex flex-wrap justify-between gap-2"><dt className="text-ink-muted">{t('checkout.summary.subtotal')}</dt><dd><Money amount={order.subtotal} /></dd></div>
              {order.discount > 0 && <div className="flex flex-wrap justify-between gap-2 text-lime-700"><dt>{t('checkout.summary.discount')}</dt><dd>−<Money amount={order.discount} /></dd></div>}
              <div className="flex flex-wrap justify-between gap-2"><dt className="text-ink-muted">{t('checkout.summary.shipping')}</dt><dd>{order.shipping.cost === 0 ? t('checkout.summary.free') : <Money amount={order.shipping.cost} />}</dd></div>
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border-subtle pt-3"><dt className="font-semibold">{t('checkout.summary.total')}</dt><dd><Money amount={order.total} className="text-price-lg" /></dd></div>
              {order.vatAmount !== undefined && order.vatRate !== undefined && <div className="flex flex-wrap justify-between gap-2 text-caption text-ink-muted"><dt>{t('checkoutExtra.invoiceVatNote', { rate: order.vatRate })}</dt><dd><Money amount={order.vatAmount} /></dd></div>}
            </dl>
            <Button variant="secondary" nativeButton={false} render={<Link to={`/invoice/${order.id}?phone=${encodeURIComponent(activePhone)}`} />} className="h-auto min-h-11 whitespace-normal py-3 [&_svg]:size-5">
              <FileText className="size-5" aria-hidden="true" />
              {t('checkoutExtra.invoicePrint')}
            </Button>
          </section>

          <div className="border-t border-border-subtle pt-5">
            <MessengerLinks
              context={{ type: 'order', orderId: order.id }}
              title={t('comm.messengers.askOrderTitle')}
              showCallUs={false}
              variant="pills"
            />
          </div>
        </div>
      )}
    </div>
  );
}
