import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Search, CheckCircle2, Clock, Truck, Home, XCircle } from 'lucide-react';
import { api } from '../../services/apiClient';
import { ORDER_STATUSES } from '../../lib/constants';
import { useLumexReducedMotion } from '../../lib/motion';
import { phoneSchema } from '../../lib/validation';
import { formatDateTime, formatPhone, getLocalized, cn } from '../../lib/utils';
import { usePageSeo } from '../../lib/seo';
import type { Locale, Order, OrderStatus } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { Money } from '../../components/common/Money';

const STEPS: { status: OrderStatus; labelKey: string; icon: any }[] = [
  { status: 'new', labelKey: 'order.status.new', icon: Clock },
  { status: 'confirmed', labelKey: 'order.status.confirmed', icon: CheckCircle2 },
  { status: 'shipped', labelKey: 'order.status.shipped', icon: Truck },
  { status: 'delivered', labelKey: 'order.status.delivered', icon: Home },
];

export function TrackOrderPage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const lang = useUiStore((s) => s.lang) as Locale;
  const prefersReduced = useLumexReducedMotion();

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void performSearch(orderIdInput, phoneInput);
  };

  const getStepIndex = (status: OrderStatus) => {
    if (status === 'cancelled') return -1;
    const map: Record<OrderStatus, number> = {
      new: 0,
      confirmed: 1,
      shipped: 2,
      delivered: 3,
      cancelled: -1,
    };
    return map[status] ?? 0;
  };

  const currentStepIdx = order ? getStepIndex(order.status) : 0;

  return (
    <div className="mx-auto max-w-3xl space-y-8 py-6">
      <Breadcrumbs
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: t('nav.trackOrder') },
        ]}
      />

      <div className="space-y-2 border-b border-lumex-mist pb-5">
        <h1 className="font-serif text-3xl font-semibold text-lumex-graphite sm:text-h1">
          {t('order.track.title')}
        </h1>
        <p className="text-lead text-lumex-stone">
          {t('order.track.subtitle')}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="rounded-xl border border-lumex-mist/90 bg-white p-6 lumex-specular space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FieldWrapper label={t('order.track.idLabel')} htmlFor="track-id">
            <Input
              id="track-id"
              value={orderIdInput}
              onChange={(e) => setOrderIdInput(e.target.value)}
              placeholder="ORD-10001"
              required
              className="uppercase font-mono"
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
          <div className="rounded-md bg-lumex-error/10 p-3 text-small text-lumex-error border border-lumex-error/30">
            {error}
          </div>
        )}

        <Button
          type="submit"
          variant="obsidian"
          loading={loading}
          className="w-full font-semibold"
        >
          <Search className="size-4 text-lumex-mint" />
          <span>{t('order.track.submit')}</span>
        </Button>
      </form>

      {order && (
        <div className="rounded-xl border border-lumex-mist/90 bg-white p-8 lumex-specular space-y-8">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-lumex-mist pb-6">
            <div>
              <p className="font-mono text-xl font-bold text-lumex-graphite">{order.id}</p>
              <p className="text-caption text-lumex-stone">
                {formatDateTime(order.createdAt, lang)}
              </p>
            </div>
            <div className="inline-flex items-center gap-2 rounded-sm border border-lumex-mist bg-lumex-sand/60 px-3.5 py-1 text-caption font-semibold uppercase tracking-[0.08em] text-lumex-graphite">
              <span className={`size-2 rounded-full ${order.status === 'delivered' ? 'bg-lumex-success' : 'bg-lumex-mint'}`} />
              <span>
                {ORDER_STATUSES[order.status]
                  ? getLocalized(ORDER_STATUSES[order.status].label, lang)
                  : order.status}
              </span>
            </div>
          </div>

          {/* Timeline */}
          {order.status === 'cancelled' ? (
            <div className="flex items-center gap-3 rounded-lg bg-lumex-error/10 p-4 text-lumex-error">
              <XCircle className="size-6 shrink-0" />
              <div>
                <p className="font-semibold">{t('order.status.cancelled')}</p>
                <p className="text-small">{order.note || ''}</p>
              </div>
            </div>
          ) : (
            <div className="relative py-4">
              <div className="absolute top-1/2 left-8 right-8 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-lumex-mist hidden sm:block">
                <div
                  className={`h-full bg-lumex-mint ${prefersReduced ? '' : 'transition-all duration-600'}`}
                  style={{ width: `${(currentStepIdx / (STEPS.length - 1)) * 100}%` }}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-6 relative z-10">
                {STEPS.map((step, idx) => {
                  const isDone = idx <= currentStepIdx;
                  const isCurrent = idx === currentStepIdx;
                  const Icon = step.icon;

                  return (
                    <div key={step.status} className="flex sm:flex-col items-center gap-4 sm:gap-2 text-left sm:text-center">
                      <div
                        className={cn(
                          'flex size-12 shrink-0 items-center justify-center rounded-full border-2 transition-colors',
                          isDone
                            ? 'border-lumex-mint bg-lumex-mint text-lumex-graphite'
                            : 'border-lumex-mist bg-white text-lumex-stone',
                          isCurrent &&
                            order.status !== 'delivered' &&
                            'ring-4 ring-lumex-mint/25',
                        )}
                      >
                        <Icon className="size-6" />
                      </div>
                      <div className="space-y-0.5">
                        <p className={`font-semibold text-small ${isCurrent ? 'text-lumex-graphite' : isDone ? 'text-lumex-graphite' : 'text-lumex-stone'}`}>
                          {t(step.labelKey)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 border-t border-lumex-mist pt-6 text-small">
            <div className="space-y-1">
              <p className="font-semibold text-lumex-graphite">{t('checkout.shipping')}</p>
              <p className="text-lumex-stone">
                {order.customer.name} ({formatPhone(order.customer.phone)})
              </p>
              <p className="text-lumex-stone">{order.shipping.city}, {order.shipping.address}</p>
            </div>
            <div className="space-y-1">
              <p className="font-semibold text-lumex-graphite">{t('checkout.paymentMethodLabel')}</p>
              <p className="text-lumex-stone">{order.payment === 'cash_on_delivery' ? t('checkout.payment.cash') : t('checkout.payment.transfer')}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
