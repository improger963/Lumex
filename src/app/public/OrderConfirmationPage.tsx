import { useEffect, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, ArrowRight, Search, AlertCircle, Printer } from 'lucide-react';
import { api } from '../../services/apiClient';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { ORDER_STATUSES, PAYMENT_METHODS, SHIPPING_METHODS, REGIONS } from '../../lib/constants';
import { scaleIn, useLumexVariants } from '../../lib/motion';
import { phoneSchema } from '../../lib/validation';
import { formatPhone, getLocalized } from '../../lib/utils';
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

export function OrderConfirmationPage() {
  const { t } = useTranslation();
  const { orderId = '' } = useParams();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const lang = useUiStore((s) => s.lang) as Locale;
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
      <div className="mx-auto max-w-md py-12 space-y-6 text-center">
        <div className="flex size-16 mx-auto items-center justify-center rounded-full bg-lumex-error/10 text-lumex-error">
          <AlertCircle className="size-8" />
        </div>
        <div className="space-y-2">
          <h1 className="font-heading text-2xl font-bold text-lumex-graphite">
            {t('order.notFound')}
          </h1>
          <p className="text-small text-lumex-stone">
            {t('order.confirmation.phonePrompt')}
          </p>
        </div>

        <form onSubmit={handlePhoneSubmit} className="space-y-4 text-left rounded-lg border border-lumex-mist bg-white p-6 shadow-soft">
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
            {phoneError && <p className="text-caption text-lumex-error">{phoneError}</p>}
          </div>
          <Button type="submit" className="w-full bg-lumex-mint text-lumex-graphite hover:bg-lumex-mint-hover font-semibold">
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
  const shippingMethodObj = SHIPPING_METHODS.find((m) => m.id === order.shipping.method);
  const paymentMethodObj = PAYMENT_METHODS.find((p) => p.id === order.payment);
  const regionObj = regions.find((r) => r.id === order.shipping.region);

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

      <div className="rounded-xl border border-lumex-mist/90 bg-white p-8 lumex-specular print:border-none print:p-0 print:shadow-none text-center space-y-6">
        <motion.div
          variants={checkVariants}
          initial="hidden"
          animate="visible"
          className="mx-auto flex size-18 items-center justify-center rounded-xl border border-lumex-mint/30 bg-lumex-mint-soft text-lumex-mint-deep"
        >
          <CheckCircle2 className="size-10" />
        </motion.div>

        <div className="space-y-2">
          <h1 className="font-serif text-3xl font-semibold text-lumex-graphite sm:text-h1">
            {t('order.confirmation.title')}
          </h1>
          <p className="font-mono text-lg font-semibold text-lumex-graphite">
            {order.id}
          </p>
        </div>

        <div className="inline-flex items-center gap-2 rounded-sm border border-lumex-mist bg-lumex-sand/60 px-3.5 py-1 text-caption font-semibold uppercase tracking-[0.08em] text-lumex-graphite">
          <span className={`size-2 rounded-full ${order.status === 'delivered' ? 'bg-lumex-success' : 'bg-lumex-mint'}`} />
          <span>{getLocalized(statusConfig.label, lang)}</span>
        </div>

        {user && (
          <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-md border border-lumex-mint/40 bg-lumex-mint-soft/50 px-4 py-3 text-left text-small">
            <span className="font-medium text-lumex-graphite">
              {t('orderConfirmation.inAccount')}
            </span>
            <Link
              to={`/account/orders/${order.id}`}
              className="inline-flex items-center gap-1 font-semibold text-lumex-graphite underline decoration-lumex-mint underline-offset-4 hover:text-lumex-stone"
            >
              <span>{t('orderConfirmation.viewInAccount')}</span>
              <ArrowRight className="size-3.5" />
            </Link>
          </div>
        )}

        {priceChanged && (
          <div className="rounded-md bg-lumex-warning/15 p-3 text-small text-lumex-graphite border border-lumex-warning/35 text-left">
            {t('checkout.errors.priceChanged')}
          </div>
        )}

        {order.couponRejected && (
          <div className="rounded-md bg-lumex-warning/15 p-3 text-small text-lumex-graphite border border-lumex-warning/35 text-left">
            {t('toast.couponRejected')}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-left border-t border-lumex-mist pt-6">
          <div className="space-y-2">
            <h2 className="font-heading text-base font-semibold text-lumex-graphite">
              {t('checkout.shipping')}
            </h2>
            <div className="text-small text-lumex-stone space-y-1">
              <p className="font-medium text-lumex-graphite">
                {order.customer.name} ({formatPhone(order.customer.phone)})
              </p>
              <p>{regionObj ? getLocalized(regionObj.name, lang) : order.shipping.region}, {order.shipping.city}</p>
              <p>{order.shipping.address}</p>
              <p className="font-medium text-lumex-graphite pt-1">
                {shippingMethodObj ? getLocalized(shippingMethodObj.label, lang) : order.shipping.method}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <h2 className="font-heading text-base font-semibold text-lumex-graphite">
              {t('checkout.paymentMethodLabel')}
            </h2>
            <div className="text-small text-lumex-stone space-y-1">
              <p className="font-medium text-lumex-graphite">
                {paymentMethodObj ? getLocalized(paymentMethodObj.label, lang) : order.payment}
              </p>
              {order.payment === 'bank_transfer' && (
                <p className="text-caption text-lumex-graphite">
                  {t('checkout.payment.transferNote')}
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="border-t border-lumex-mist pt-6 space-y-3 text-left">
          <h2 className="font-heading text-base font-semibold text-lumex-graphite">
            {t('cart.title')}
          </h2>
          <div className="divide-y divide-lumex-mist">
            {order.items.map((item) => (
              <div key={item.productId} className="flex items-center justify-between py-3 text-small">
                <div>
                  <p className="font-medium text-lumex-graphite">{getLocalized(item.name, lang)}</p>
                  <p className="text-caption text-lumex-stone">x{item.qty} · <Money amount={item.price} /></p>
                </div>
                <Money amount={item.price * item.qty} className="font-mono font-semibold text-lumex-graphite" />
              </div>
            ))}
          </div>

          <div className="space-y-2 pt-4 border-t border-lumex-mist text-small">
            <div className="flex justify-between text-lumex-stone">
              <span>{t('cart.subtotal')}</span>
              <span className="font-mono text-lumex-graphite"><Money amount={order.subtotal} /></span>
            </div>
            {order.discount > 0 && (
              <div className="flex justify-between text-lumex-graphite">
                <span>{t('checkout.summary.discount')}</span>
                <span className="font-mono">- <Money amount={order.discount} /></span>
              </div>
            )}
            <div className="flex justify-between text-lumex-stone">
              <span>{t('checkout.summary.shipping')}</span>
              <span className="font-mono text-lumex-graphite">
                {order.shipping.cost === 0 ? t('checkout.summary.free') : <Money amount={order.shipping.cost} />}
              </span>
            </div>
            <div className="flex justify-between border-t border-lumex-mist pt-3 font-heading text-lg font-bold text-lumex-graphite">
              <span>{t('checkout.summary.total')}</span>
              <span className="font-mono text-xl text-lumex-graphite"><Money amount={order.total} /></span>
            </div>
          </div>
        </div>

        <div className="no-print flex flex-col sm:flex-row items-center justify-center gap-3 pt-6 border-t border-lumex-mist">
          <Button
            type="button"
            variant="outline"
            onClick={() => window.print()}
          >
            <Printer className="size-4" />
            <span>{t('admin.orders.detail.print')}</span>
          </Button>
          <Link
            to={`/track-order?orderId=${order.id}&phone=${encodeURIComponent(order.customer.phone)}`}
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-small font-medium shadow-soft transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            <Search className="size-4 mr-2" />
            <span>{t('order.confirmation.track')}</span>
          </Link>
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-lumex-dark-grad px-5 py-2.5 text-small font-semibold text-white hover:opacity-92 transition-opacity shadow-soft"
          >
            <span>{t('common.backHome')}</span>
            <ArrowRight className="size-4 ml-2" />
          </Link>
        </div>
      </div>
    </div>
  );
}
