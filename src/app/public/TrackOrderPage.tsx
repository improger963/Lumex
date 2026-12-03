import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Search } from 'lucide-react';
import { api } from '../../services/apiClient';
import { ORDER_STATUSES, PAYMENT_METHODS, PAYMENT_STATUSES } from '../../lib/constants';
import { phoneSchema } from '../../lib/validation';
import { formatDateTime, formatPhone, getLocalized } from '../../lib/utils';
import { usePageSeo } from '../../lib/seo';
import type { Locale, Order } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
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

  const initialOrderId = searchParams.get('orderId') || '';
  const initialPhone = searchParams.get('phone') || '';

  const [orderIdInput, setOrderIdInput] = useState(initialOrderId);
  const [phoneInput, setPhoneInput] = useState(initialPhone);

  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  usePageSeo({
    title: `${t('nav.trackOrder')} — LUMEX`,
    description: t('pages.homeSeoDesc'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  const performSearch = async (id: string, ph: string) => {
    if (!id.trim() || !ph.trim()) return;
    const parsedPhone = phoneSchema.safeParse(ph);
    if (!parsedPhone.success) {
      setError(t('validation.phoneInvalid'));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await api.getOrder(id, parsedPhone.data);
      setOrder(res);
      setSearchParams({ orderId: id.trim().toUpperCase(), phone: parsedPhone.data });
    } catch {
      setError(t('order.notFound'));
      setOrder(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setOrderIdInput(initialOrderId);
    setPhoneInput(initialPhone);
    if (initialOrderId && initialPhone) {
      void performSearch(initialOrderId, initialPhone);
    }
  }, [initialOrderId, initialPhone]);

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void performSearch(orderIdInput, phoneInput);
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
        <div className="space-y-8 rounded-hero border border-border-subtle bg-surface p-4 shadow-2 sm:p-8">
          <div className="flex flex-col items-start justify-between gap-4 border-b border-border-subtle pb-6 sm:flex-row sm:items-center">
            <div>
              <p className="font-mono text-xl font-bold text-ink tabular-nums">{order.id}</p>
              <p className="text-caption text-ink-muted tabular-nums">
                {formatDateTime(order.createdAt, lang)}
              </p>
            </div>
            <div className="inline-flex items-center gap-2 rounded-full border border-border-subtle bg-surface-muted px-3.5 py-1 text-caption font-semibold uppercase tracking-[0.06em] text-ink">
              <span className={`size-2 rounded-full ${order.status === 'delivered' ? 'bg-status-success' : 'bg-emerald-600'}`} />
              <span>
                {ORDER_STATUSES[order.status]
                  ? getLocalized(ORDER_STATUSES[order.status].label, lang)
                  : order.status}
              </span>
            </div>
          </div>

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
            <div className="space-y-1">
              <p className="font-semibold text-ink">{t('checkout.paymentMethodLabel')}</p>
              <p className="text-ink-muted">
                {paymentMethodMeta
                  ? getLocalized(paymentMethodMeta.label, lang)
                  : order.payment}
              </p>
              {paymentStatusMeta && (
                <p className="text-caption text-ink-muted">
                  {t('checkoutExtra.paymentStatusLabel')}:{' '}
                  <span className="font-medium text-ink">
                    {getLocalized(paymentStatusMeta.label, lang)}
                  </span>
                </p>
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
