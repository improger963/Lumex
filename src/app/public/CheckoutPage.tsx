import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { Check, CheckCircle2, ChevronDown, ChevronUp, Loader2, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useCartStore } from '../../store/cartStore';
import { useCheckoutStore } from '../../store/checkoutStore';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import { useMyAddresses } from '../../hooks/useAddresses';
import { useProducts } from '../../hooks/useProducts';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { api } from '../../services/apiClient';
import { REGIONS, PAYMENT_METHODS, SHIPPING_METHODS } from '../../lib/constants';
import { orderFormSchema, type OrderFormValues } from '../../lib/validation';
import { getLocalized, formatAmd } from '../../lib/utils';
import { usePageSeo } from '../../lib/seo';
import type { Locale, Product } from '../../services/types';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { LumexImage } from '../../components/common/LumexImage';
import { Money } from '../../components/common/Money';

const DRAFT_KEY = 'lumex_checkout_draft';

export function CheckoutPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const lang = useUiStore((s) => s.lang) as Locale;
  const user = useAuthStore((s) => s.user);

  usePageSeo({
    title: `${t('checkout.title')} — LUMEX`,
    description: t('pages.homeSeoDesc'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  const items = useCartStore((s) => s.items);
  const clearCart = useCartStore((s) => s.clear);
  const coupon = useCheckoutStore((s) => s.coupon);
  const setCoupon = useCheckoutStore((s) => s.setCoupon);
  const clearCoupon = useCheckoutStore((s) => s.clearCoupon);

  const [activeStep, setActiveStep] = useState<1 | 2 | 3>(1);
  const [completedSteps, setCompletedSteps] = useState<number[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [selectedAddressId, setSelectedAddressId] = useState('');

  const addressesQuery = useMyAddresses();
  const savedAddresses = addressesQuery.data ?? [];
  const { data: settings } = useStoreSettings();
  const regions = settings?.regions && settings.regions.length > 0 ? settings.regions : REGIONS;
  const productsQuery = useProducts({ pageSize: 300 });
  const allProducts = productsQuery.data?.items ?? [];
  const productsById = Object.fromEntries(allProducts.map((p) => [p.id, p]));

  const validItems = items.filter((i) => {
    const p = productsById[i.productId];
    return p && p.active;
  });

  useEffect(() => {
    if (items.length === 0) {
      toast.info(t('checkout.errors.emptyCart'));
      navigate('/cart', { replace: true });
    }
  }, [items.length, navigate, t]);

  const savedDraft = typeof window !== 'undefined' ? sessionStorage.getItem(DRAFT_KEY) : null;
  const initialDraft = savedDraft ? JSON.parse(savedDraft) : null;

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    trigger,
    formState: { errors },
  } = useForm<OrderFormValues>({
    resolver: zodResolver(orderFormSchema),
    defaultValues: initialDraft || {
      customer: {
        name: user?.name || '',
        phone: user?.phone || '',
        email: user?.email || '',
      },
      shipping: {
        region: 'yerevan',
        city: 'Երևան',
        address: '',
        method: 'courier',
      },
      payment: 'cash_on_delivery',
      couponCode: coupon?.code || '',
      note: '',
    },
  });

  const watchedValues = watch();

  useEffect(() => {
    if (user) {
      if (!watchedValues.customer?.name) {
        setValue('customer.name', user.name);
      }
      if (!watchedValues.customer?.phone) {
        setValue('customer.phone', user.phone);
      }
      if (!watchedValues.customer?.email) {
        setValue('customer.email', user.email);
      }
    }
  }, [user, setValue]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(watchedValues));
    }
  }, [watchedValues]);

  const subtotal = validItems.reduce((sum, item) => {
    const p = productsById[item.productId];
    return p ? sum + p.price * item.qty : sum;
  }, 0);

  const selectedRegionId = watchedValues.shipping?.region || 'yerevan';
  const selectedMethod = watchedValues.shipping?.method || 'courier';
  const regionObj = regions.find((r) => r.id === selectedRegionId);

  const shippingCost =
    selectedMethod === 'pickup'
      ? 0
      : !regionObj
        ? 2500
        : regionObj.freeAbove && subtotal >= regionObj.freeAbove
          ? 0
          : regionObj.shippingCost;

  const discount = coupon ? coupon.discount : 0;
  const total = Math.max(0, subtotal - discount + shippingCost);

  const handleStepComplete = async (step: 1 | 2 | 3) => {
    let fieldsToVerify: (keyof OrderFormValues | `customer.${keyof OrderFormValues['customer']}` | `shipping.${keyof OrderFormValues['shipping']}`)[] = [];
    if (step === 1) {
      fieldsToVerify = ['customer.name', 'customer.phone', 'customer.email'];
    } else if (step === 2) {
      fieldsToVerify = ['shipping.region', 'shipping.city', 'shipping.address', 'shipping.method'];
    } else {
      fieldsToVerify = ['payment'];
    }

    const isValid = await trigger(fieldsToVerify as any);
    if (isValid) {
      if (!completedSteps.includes(step)) {
        setCompletedSteps((prev) => [...prev, step]);
      }
      if (step < 3) {
        setActiveStep((s) => (s + 1) as any);
      }
    }
  };

  const onSubmit = async (values: OrderFormValues) => {
    setSubmitting(true);
    setServerError(null);
    try {
      const payload = {
        ...(user?.id ? { userId: user.id } : {}),
        items: validItems.map((i) => ({ productId: i.productId, qty: i.qty })),
        customer: values.customer,
        shipping: {
          region: values.shipping.region,
          city: values.shipping.city,
          address: values.shipping.method === 'pickup' ? 'Ինքնաառաքում խանութից' : values.shipping.address,
          method: values.shipping.method,
        },
        payment: values.payment,
        couponCode: coupon?.code,
        note: values.note,
      };

      const order = await api.createOrder(payload);

      if (order.couponRejected) {
        toast.warning(t('toast.couponRejected'));
      } else {
        toast.success(t('toast.orderPlaced'));
      }

      clearCart();
      clearCoupon();
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem(DRAFT_KEY);
      }

      navigate(`/order-confirmation/${order.id}`, {
        state: { phone: values.customer.phone },
      });
    } catch (err: any) {
      if (err?.code === 'OUT_OF_STOCK') {
        setServerError(t('checkout.errors.outOfStock'));
        toast.error(t('checkout.errors.outOfStock'));
      } else {
        setServerError(err?.message || t('common.error'));
        toast.error(err?.message || t('common.error'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: t('cart.title'), to: '/cart' },
          { label: t('checkout.title') },
        ]}
      />

      <div>
        <h1 className="font-heading text-2xl font-bold text-lumex-graphite sm:text-h1">
          {t('checkout.title')}
        </h1>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3 lg:items-start">
        <div className="lg:col-span-2 space-y-4">
          {serverError && (
            <div className="rounded-lg bg-lumex-error/10 p-4 text-small text-lumex-error border border-lumex-error/30">
              {serverError}
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            {/* Step 1: Contact */}
            <div className="rounded-lg border border-lumex-mist bg-white shadow-soft overflow-hidden">
              <button
                type="button"
                onClick={() => setActiveStep(1)}
                className="flex w-full items-center justify-between p-5 text-left font-heading text-lg font-bold text-lumex-graphite bg-white hover:bg-lumex-sand/50 transition-colors"
                aria-expanded={activeStep === 1}
              >
                <div className="flex items-center gap-3">
                  <span className={`flex size-7 items-center justify-center rounded-full text-small font-semibold ${completedSteps.includes(1) ? 'bg-lumex-success text-white' : activeStep === 1 ? 'bg-lumex-amber text-lumex-graphite' : 'bg-lumex-mist text-lumex-stone'}`}>
                    {completedSteps.includes(1) ? <Check className="size-4" /> : '1'}
                  </span>
                  <span>{t('checkout.steps.contact')}</span>
                </div>
                {activeStep !== 1 && <ChevronDown className="size-5 text-lumex-stone" />}
              </button>

              {activeStep === 1 && (
                <div className="border-t border-lumex-mist p-6 space-y-4">
                  {user && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-lumex-mist bg-lumex-sand/60 px-3.5 py-2.5 text-small">
                      <span className="text-lumex-graphite">
                        {t('checkout.loggedInAs', { email: user.email })}
                      </span>
                      <Link
                        to="/login?next=/checkout"
                        className="font-medium text-lumex-graphite underline decoration-lumex-amber underline-offset-4 hover:text-lumex-stone"
                      >
                        {t('checkout.changeAccount')}
                      </Link>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor="checkout-name">{t('checkout.fields.name')}</Label>
                    <Input id="checkout-name" {...register('customer.name')} placeholder={t('checkout.fields.name')} />
                    {errors.customer?.name && (
                      <p className="text-caption text-lumex-error">{t(errors.customer.name.message || 'validation.required')}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="checkout-phone">{t('checkout.fields.phone')}</Label>
                    <Input id="checkout-phone" inputMode="tel" autoComplete="tel" {...register('customer.phone')} placeholder="+374..." />
                    {errors.customer?.phone && (
                      <p className="text-caption text-lumex-error">{t(errors.customer.phone.message || 'validation.required')}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="checkout-email">{t('checkout.fields.email')}</Label>
                    <Input id="checkout-email" type="email" autoComplete="email" {...register('customer.email')} placeholder="name@example.com" />
                    {errors.customer?.email && (
                      <p className="text-caption text-lumex-error">{t(errors.customer.email.message || 'validation.required')}</p>
                    )}
                  </div>

                  <div className="flex justify-end pt-2">
                    <Button
                      type="button"
                      onClick={() => void handleStepComplete(1)}
                      className="bg-lumex-amber text-lumex-graphite hover:bg-lumex-amber-hover"
                    >
                      {t('common.next')}
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Step 2: Shipping */}
            <div className="rounded-lg border border-lumex-mist bg-white shadow-soft overflow-hidden">
              <button
                type="button"
                onClick={() => setActiveStep(2)}
                className="flex w-full items-center justify-between p-5 text-left font-heading text-lg font-bold text-lumex-graphite bg-white hover:bg-lumex-sand/50 transition-colors"
                aria-expanded={activeStep === 2}
              >
                <div className="flex items-center gap-3">
                  <span className={`flex size-7 items-center justify-center rounded-full text-small font-semibold ${completedSteps.includes(2) ? 'bg-lumex-success text-white' : activeStep === 2 ? 'bg-lumex-amber text-lumex-graphite' : 'bg-lumex-mist text-lumex-stone'}`}>
                    {completedSteps.includes(2) ? <Check className="size-4" /> : '2'}
                  </span>
                  <span>{t('checkout.steps.shipping')}</span>
                </div>
                {activeStep !== 2 && <ChevronDown className="size-5 text-lumex-stone" />}
              </button>

              {activeStep === 2 && (
                <div className="border-t border-lumex-mist p-6 space-y-4">
                  <div className="space-y-1.5">
                    <Label>{t('checkout.fields.method')}</Label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {SHIPPING_METHODS.map((m) => (
                        <label
                          key={m.id}
                          className={`flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors ${selectedMethod === m.id ? 'border-lumex-amber bg-lumex-amber-soft/30' : 'border-lumex-mist bg-white hover:border-lumex-stone'}`}
                        >
                          <input
                            type="radio"
                            value={m.id}
                            {...register('shipping.method')}
                            className="mt-1"
                          />
                          <div className="space-y-1">
                            <span className="font-semibold text-lumex-graphite">
                              {getLocalized(m.label, lang)}
                            </span>
                            <p className="text-caption text-lumex-stone">
                              {getLocalized(m.description, lang)}
                            </p>
                          </div>
                        </label>
                      ))}
                    </div>
                  </div>

                  {user && savedAddresses.length > 0 && (
                    <div className="space-y-1.5">
                      <Label htmlFor="checkout-saved-address">
                        {t('checkout.pickAddress')}
                      </Label>
                      <select
                        id="checkout-saved-address"
                        value={selectedAddressId}
                        onChange={(e) => {
                          const addrId = e.target.value;
                          setSelectedAddressId(addrId);
                          const chosen = savedAddresses.find(
                            (a) => a.id === addrId,
                          );
                          if (chosen) {
                            setValue('shipping.region', chosen.region, {
                              shouldValidate: true,
                            });
                            setValue('shipping.city', chosen.city, {
                              shouldValidate: true,
                            });
                            setValue('shipping.address', chosen.address, {
                              shouldValidate: true,
                            });
                          }
                        }}
                        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-small ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <option value="">
                          {t('checkout.pickAddressPlaceholder')}
                        </option>
                        {savedAddresses.map((addr) => {
                          const regObj = regions.find(
                            (r) => r.id === addr.region,
                          );
                          const regLabel = regObj
                            ? getLocalized(regObj.name, lang)
                            : addr.region;
                          return (
                            <option key={addr.id} value={addr.id}>
                              {addr.label} — {regLabel}, {addr.city},{' '}
                              {addr.address}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor="checkout-region">{t('checkout.fields.region')}</Label>
                    <select
                      id="checkout-region"
                      {...register('shipping.region')}
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-small ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {regions.map((reg) => (
                        <option key={reg.id} value={reg.id}>
                          {getLocalized(reg.name, lang)} ({formatAmd(reg.shippingCost)}
                          {reg.freeAbove ? `, ${t('checkout.summary.free')} > ${formatAmd(reg.freeAbove)}` : ''})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="checkout-city">{t('checkout.fields.city')}</Label>
                    <Input id="checkout-city" {...register('shipping.city')} placeholder={t('checkout.fields.city')} />
                  </div>

                  {selectedMethod === 'courier' ? (
                    <div className="space-y-1.5">
                      <Label htmlFor="checkout-address">{t('checkout.fields.address')}</Label>
                      <Input id="checkout-address" autoComplete="street-address" {...register('shipping.address')} placeholder={t('checkout.fields.address')} />
                      {errors.shipping?.address && (
                        <p className="text-caption text-lumex-error">{t(errors.shipping.address.message || 'validation.required')}</p>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-md bg-lumex-sand p-4 text-small text-lumex-stone space-y-1">
                      <p className="font-semibold text-lumex-graphite">{t('checkout.delivery.pickup')}</p>
                      <p>{t('checkout.delivery.pickupAddress')}</p>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor="checkout-note">{t('checkout.fields.note')}</Label>
                    <Input id="checkout-note" {...register('note')} placeholder="..." />
                  </div>

                  <div className="flex justify-end pt-2">
                    <Button
                      type="button"
                      onClick={() => void handleStepComplete(2)}
                      className="bg-lumex-amber text-lumex-graphite hover:bg-lumex-amber-hover"
                    >
                      {t('common.next')}
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Step 3: Payment */}
            <div className="rounded-lg border border-lumex-mist bg-white shadow-soft overflow-hidden">
              <button
                type="button"
                onClick={() => setActiveStep(3)}
                className="flex w-full items-center justify-between p-5 text-left font-heading text-lg font-bold text-lumex-graphite bg-white hover:bg-lumex-sand/50 transition-colors"
                aria-expanded={activeStep === 3}
              >
                <div className="flex items-center gap-3">
                  <span className={`flex size-7 items-center justify-center rounded-full text-small font-semibold ${completedSteps.includes(3) ? 'bg-lumex-success text-white' : activeStep === 3 ? 'bg-lumex-amber text-lumex-graphite' : 'bg-lumex-mist text-lumex-stone'}`}>
                    {completedSteps.includes(3) ? <Check className="size-4" /> : '3'}
                  </span>
                  <span>{t('checkout.steps.payment')}</span>
                </div>
                {activeStep !== 3 && <ChevronDown className="size-5 text-lumex-stone" />}
              </button>

              {activeStep === 3 && (
                <div className="border-t border-lumex-mist p-6 space-y-4">
                  <div className="space-y-3">
                    {PAYMENT_METHODS.map((p) => (
                      <label
                        key={p.id}
                        className={`flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors ${watchedValues.payment === p.id ? 'border-lumex-amber bg-lumex-amber-soft/30' : 'border-lumex-mist bg-white hover:border-lumex-stone'}`}
                      >
                        <input
                          type="radio"
                          value={p.id}
                          {...register('payment')}
                          className="mt-1"
                        />
                        <div className="space-y-1">
                          <span className="font-semibold text-lumex-graphite">
                            {getLocalized(p.label, lang)}
                          </span>
                          <p className="text-caption text-lumex-stone">
                            {getLocalized(p.description, lang)}
                          </p>
                          {p.id === 'bank_transfer' && watchedValues.payment === 'bank_transfer' && (
                            <p className="pt-2 text-small text-lumex-graphite font-medium">
                              {t('checkout.payment.transferNote')}
                            </p>
                          )}
                        </div>
                      </label>
                    ))}
                  </div>

                  <div className="flex justify-end pt-2">
                    <Button
                      type="button"
                      onClick={() => void handleStepComplete(3)}
                      className="bg-lumex-amber text-lumex-graphite hover:bg-lumex-amber-hover"
                    >
                      {t('common.next')}
                    </Button>
                  </div>
                </div>
              )}
            </div>

            <div className="pt-4">
              <Button
                type="submit"
                size="lg"
                disabled={submitting || completedSteps.length < 3}
                className="w-full bg-lumex-amber text-lumex-graphite hover:bg-lumex-amber-hover font-bold text-base h-14 shadow-hover"
              >
                {submitting && <Loader2 className="size-5 animate-spin mr-2" />}
                {t('checkout.submit')} (<Money amount={total} />)
              </Button>
            </div>
          </form>
        </div>

        {/* Right Summary Column */}
        <div className="rounded-lg border border-lumex-mist bg-lumex-sand p-6 shadow-soft space-y-6 lg:sticky lg:top-24">
          <h2 className="font-heading text-lg font-bold text-lumex-graphite">
            {t('checkout.summary.subtotal')}
          </h2>

          <div className="max-h-72 overflow-y-auto space-y-3 pr-1 divide-y divide-lumex-mist/50">
            {validItems.map((item) => {
              const p = productsById[item.productId];
              if (!p) return null;
              const name = getLocalized(p.name, lang);
              return (
                <div key={item.productId} className="flex items-center gap-3 pt-3 first:pt-0">
                  <div className="size-12 shrink-0 overflow-hidden rounded bg-white">
                    <LumexImage src={p.images[0] || ''} alt={name} className="size-full object-cover" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-1 text-small font-medium text-lumex-graphite">{name}</p>
                    <p className="text-caption text-lumex-stone">x{item.qty}</p>
                  </div>
                  <Money amount={p.price * item.qty} className="font-mono text-small font-semibold text-lumex-graphite" />
                </div>
              );
            })}
          </div>

          <div className="space-y-3 border-t border-lumex-mist pt-4 text-small">
            <div className="flex items-center justify-between text-lumex-stone">
              <span>{t('checkout.summary.subtotal')}</span>
              <span className="font-mono font-medium text-lumex-graphite">
                <Money amount={subtotal} />
              </span>
            </div>

            {coupon && (
              <div className="flex items-center justify-between text-lumex-graphite">
                <span>{t('checkout.summary.discount')} ({coupon.code})</span>
                <span className="font-mono font-medium">
                  - <Money amount={discount} />
                </span>
              </div>
            )}

            <div className="flex items-center justify-between text-lumex-stone">
              <span>{t('checkout.summary.shipping')}</span>
              <span className="font-mono font-medium text-lumex-graphite">
                {shippingCost === 0 ? t('checkout.summary.free') : <Money amount={shippingCost} />}
              </span>
            </div>

            <div className="flex items-center justify-between border-t border-lumex-mist pt-3 font-heading text-xl font-bold text-lumex-graphite">
              <span>{t('checkout.summary.total')}</span>
              <span className="font-mono text-2xl text-lumex-graphite">
                <Money amount={total} />
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
