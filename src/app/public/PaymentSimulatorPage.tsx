import { useEffect, useState } from 'react';
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { AlertCircle, CheckCircle2, CreditCard, ShieldCheck, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { Money } from '../../components/common/Money';
import { SparkSpinner } from '../../components/common/SparkSpinner';
import { Button } from '../../components/ui/button';
import { PAYMENT_METHODS } from '../../lib/constants';
import { usePageSeo } from '../../lib/seo';
import { formatAmd, getLocalized } from '../../lib/utils';
import { api } from '../../services/apiClient';
import type { Locale, Order } from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';

export function PaymentSimulatorPage() {
  const { t } = useTranslation();
  const { orderId = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const lang = useUiStore((s) => s.lang) as Locale;
  const user = useAuthStore((s) => s.user);

  const routeState = location.state as {
    phone?: string;
    priceChanged?: boolean;
  } | null;
  const phone = routeState?.phone ?? searchParams.get('phone') ?? undefined;
  const priceChanged = Boolean(routeState?.priceChanged);

  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [submittingOutcome, setSubmittingOutcome] = useState<'paid' | 'failed' | null>(null);
  const [error, setError] = useState(false);

  usePageSeo({
    title: `${t('checkoutExtra.paymentSimTitle')} — LUMEX`,
    description: t('pages.homeSeoDesc'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  useEffect(() => {
    if (!orderId || (!phone && !user)) {
      setLoading(false);
      setError(true);
      return;
    }

    let mounted = true;
    setLoading(true);
    setError(false);

    const request = phone ? api.getOrder(orderId, phone) : api.getMyOrder(orderId);
    request
      .then((res) => {
        if (mounted) setOrder(res);
      })
      .catch(() => {
        if (mounted) setError(true);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [orderId, phone, user]);

  const handleOutcome = async (outcome: 'paid' | 'failed') => {
    if (!order) return;
    setSubmittingOutcome(outcome);
    try {
      await api.simulateOrderPayment(order.id, outcome, phone ?? order.customer.phone);
      void queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
      if (outcome === 'paid') {
        toast.success(t('toast.orderPlaced'));
      }
      navigate(`/order-confirmation/${order.id}`, {
        replace: true,
        state: {
          phone: phone ?? order.customer.phone,
          priceChanged,
        },
      });
    } catch {
      toast.error(t('common.error'));
    } finally {
      setSubmittingOutcome(null);
    }
  };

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
        <Button nativeButton={false} render={<Link to="/catalog" />}>
          {t('common.backHome')}
        </Button>
      </div>
    );
  }

  const paymentMeta = PAYMENT_METHODS.find((m) => m.id === order.payment);
  const methodLabel = paymentMeta
    ? getLocalized(paymentMeta.label, lang)
    : order.payment;

  return (
    <div className="mx-auto max-w-xl space-y-6 py-6">
      <Breadcrumbs
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: t('checkout.title'), to: '/checkout' },
          { label: t('checkoutExtra.paymentSimTitle') },
        ]}
      />

      <div className="space-y-6 rounded-hero border border-border-subtle bg-surface p-6 shadow-2 sm:p-8">
        <div className="flex items-start gap-4 border-b border-border-subtle pb-5">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700">
            <CreditCard className="size-6" strokeWidth={1.75} />
          </div>
          <div className="space-y-1">
            <h1 className="font-heading text-h2 font-extrabold tracking-[-0.025em] text-ink">
              {t('checkoutExtra.paymentSimTitle')}
            </h1>
            <p className="text-small text-ink-muted">
              {t('checkoutExtra.paymentSimSubtitle', {
                method: methodLabel,
                amount: formatAmd(order.total),
              })}
            </p>
            <p className="font-mono text-caption text-ink-muted">
              {order.id}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-card border border-border-subtle bg-surface-muted px-4 py-3.5">
          <span className="text-small font-medium text-ink-muted">
            {t('checkout.summary.total')}
          </span>
          <Money
            amount={order.total}
            className="text-price-lg text-ink"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Button
            type="button"
            size="lg"
            loading={submittingOutcome === 'paid'}
            disabled={submittingOutcome !== null}
            onClick={() => void handleOutcome('paid')}
            className="w-full"
          >
            <CheckCircle2 className="size-4" strokeWidth={1.75} />
            <span>{t('checkoutExtra.paymentSimSuccess')}</span>
          </Button>
          <Button
            type="button"
            size="lg"
            variant="secondary"
            loading={submittingOutcome === 'failed'}
            disabled={submittingOutcome !== null}
            onClick={() => void handleOutcome('failed')}
            className="w-full"
          >
            <XCircle className="size-4" strokeWidth={1.75} />
            <span>{t('checkoutExtra.paymentSimFail')}</span>
          </Button>
        </div>

        <div className="flex items-center gap-2 border-t border-border-subtle pt-4 text-caption text-ink-muted">
          <ShieldCheck className="size-4 shrink-0 text-emerald-700" strokeWidth={1.75} />
          <span>{order.customer.name} · {order.customer.phone}</span>
        </div>
      </div>
    </div>
  );
}
