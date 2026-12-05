import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Search, Truck } from 'lucide-react';
import { useTrackOrder } from '../../hooks/useOrders';
import { PromisedDates } from '../../components/delivery/PromisedDates';
import { usePromisedLabel } from '../../hooks/useDelivery';
import { PAYMENT_METHODS, PAYMENT_STATUSES } from '../../lib/constants';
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
import { MessengerLinks } from '../../components/communication/MessengerLinks';
import { OrderTimeline } from '../../components/order/OrderTimeline';

export function TrackOrderPage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const lang = useUiStore((s) => s.lang) as Locale;
  const setContactContext = useUiStore((s) => s.setContactContext);

  const initialOrderId = (searchParams.get('orderId') || '').trim().toUpperCase();
  const initialPhone = (searchParams.get('phone') || '').trim();
  const initialPhoneCheck = initialPhone ? phoneSchema.safeParse(initialPhone) : null;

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
    title: `${t('nav.trackOrder')} — LUMEX`,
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
    const parsedPhone = phoneSchema.safeParse(ph);
    if (!parsedPhone.success) {
      setValidationError(t('validation.phoneInvalid'));
      return;
    }
    setValidationError(null);
    if (id === activeOrderId && parsedPhone.data === activePhone) {
      void trackQuery.refetch();
    } else {
      setSearchParams({ orderId: id, phone: parsedPhone.data });
    }
  };

  const paymentMethodMeta = order
    ? PAYMENT_METHODS.find((m) => m.id === order.payment)
    : undefined;
  const paymentStatusMeta = order
    ? PAYMENT_STATUSES[order.paymentStatus]
    : undefined;

  return (
    <div className="mx-auto max-w-3xl space-y-8 py-6">
      <Breadcrumbs
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: t('nav.trackOrder') },
        ]}
      />

      <div className="space-y-2 border-b border-border-subtle pb-5">
        <h1 className="font-heading text-h2 font-extrabold tracking-tight text-ink sm:text-h1">
          {t('order.track.title')}
        </h1>
        <p className="text-lead text-ink-muted">
          {t('order.track.subtitle')}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 rounded-card border border-border-subtle bg-surface p-4 shadow-1 sm:p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FieldWrapper label={t('order.track.idLabel')} htmlFor="track-id">
            <Input
              id="track-id"
              value={orderIdInput}
              onChange={(e) => setOrderIdInput(e.target.value)}
              placeholder="ORD-10001"
              required
              className="font-mono uppercase"
            />
          </FieldWrapper>
          <FieldWrapper label={t('checkout.fields.phone')} htmlFor="track-phone">
            <Input
              id="track-phone"
              inputMode="tel"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="+374..."
              required
            />
          </FieldWrapper>
        </div>

        {error && (
          <div className="rounded-control border border-status-danger/30 bg-status-danger/10 p-3 text-small text-status-danger">
            {error}
          </div>
        )}

        <Button
          type="submit"
          loading={loading}
          className="w-full font-semibold"
        >
          <Search className="size-4" strokeWidth={1.75} />
          <span>{t('order.track.submit')}</span>
        </Button>
      </form>

      {order && (
        <div
          className={cn(
            'space-y-8 rounded-hero border bg-surface p-4 shadow-2 transition-colors duration-500 motion-reduce:transition-none sm:p-8',
            liveUpdated ? 'border-emerald-500 ring-2 ring-emerald-500/20' : 'border-border-subtle',
          )}
        >
          <div className="flex flex-col items-start justify-between gap-4 border-b border-border-subtle pb-6 sm:flex-row sm:items-center">
            <div>
              <p className="font-mono text-h4 font-bold text-ink tabular-nums">{order.id}</p>
              <p className="text-caption text-ink-muted tabular-nums">
                {formatDateTime(order.createdAt, lang)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {liveUpdated && (
                <StatusPill
                  tone="emerald"
                  dot
                  data-testid="order-live-updated-badge"
                  className="text-micro"
                >
                  {t('realtimeUi.updatedJustNow')}
                </StatusPill>
              )}
              <StatusBadge status={order.status} dot />
            </div>
          </div>

          {promisedLabel && (
            <div
              data-testid="track-order-promised-delivery"
              className={cn(
                'inline-flex max-w-full flex-col items-center gap-1 rounded-control border px-4 py-2 text-center text-small font-semibold',
                order.promisedAdjustedAt
                  ? 'border-status-warning/40 bg-status-warning/10 text-lumex-warning-text'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800',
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
              <p className="text-ink-muted">{order.shipping.city}, {order.shipping.address}</p>
            </div>
            <div className="space-y-2">
              <p className="font-semibold text-ink">{t('checkout.paymentMethodLabel')}</p>
              <p className="text-ink-muted">
                {paymentMethodMeta
                  ? getLocalized(paymentMethodMeta.label, lang)
                  : order.payment}
              </p>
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
