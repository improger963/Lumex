import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown } from 'lucide-react';
import { toast } from 'sonner';
import { useCartStore } from '../../store/cartStore';
import { useCheckoutStore } from '../../store/checkoutStore';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import { useMyAddresses } from '../../hooks/useAddresses';
import { useProductsByIds } from '../../hooks/useProducts';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { api } from '../../services/apiClient';
import { REGIONS, PAYMENT_METHODS, SHIPPING_METHODS } from '../../lib/constants';
import { orderFormSchema, type OrderFormValues } from '../../lib/validation';
import { getLocalized, formatAmd, cn } from '../../lib/utils';
import { usePageSeo } from '../../lib/seo';
import type { Locale } from '../../services/types';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { LumexImage } from '../../components/common/LumexImage';
import { Money } from '../../components/common/Money';

const DRAFT_KEY = 'lumex_checkout_draft';

export function CheckoutPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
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
  const cartProductIds = useMemo(
    () => items.map((i) => i.productId),
    [items],
  );
  const productsQuery = useProductsByIds(cartProductIds);
  const allProducts = productsQuery.data ?? [];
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

  const initialDraft = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const savedDraft = sessionStorage.getItem(DRAFT_KEY);
    if (!savedDraft) return null;
    try {
      const parsed = JSON.parse(savedDraft);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      sessionStorage.removeItem(DRAFT_KEY);
      return null;
    }
  }, []);

  const defaultCity = lang === 'ru' ? 'Ереван' : 'Երևան';

  const {
    register,
    handleSubmit,
    watch,
    getValues,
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
        city: defaultCity,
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
      const current = getValues('customer');
      if (!current?.name) {
        setValue('customer.name', user.name);
      }
      if (!current?.phone) {
        setValue('customer.phone', user.phone);
      }
      if (!current?.email) {
        setValue('customer.email', user.email);
      }
    }
  }, [user, getValues, setValue]);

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

  useEffect(() => {
    if (!coupon || !productsQuery.isSuccess) return;
    if (subtotal <= 0) {
      clearCoupon();
      return;
    }
    let cancelled = false;
    void api
      .validateCoupon(coupon.code, subtotal)
      .then((res) => {
        if (cancelled) return;
        if (!res.valid || res.discount === undefined) {
          clearCoupon();
          toast.warning(t('toast.couponRejected'));
        } else if (res.discount !== coupon.discount) {
          setCoupon({ ...coupon, discount: res.discount });
        }
      })
      .catch(() => {
        // ignore transient error
      });
    return () => {
      cancelled = true;
    };
  }, [coupon, subtotal, productsQuery.isSuccess, clearCoupon, setCoupon, t]);

  const discount = coupon
    ? coupon.type === 'percent'
      ? Math.round((subtotal * coupon.value) / 100)
      : Math.min(subtotal, coupon.value)
    : 0;
  const total = Math.max(0, subtotal - discount + shippingCost);

  const handleStepComplete = async (step: 1 | 2 | 3) => {
    let fieldsToVerify: (keyof OrderFormValues | `customer.${keyof OrderFormValues['customer']}` | `shipping.${keyof OrderFormValues['shipping']}`)[] = [];
    if (step === 1) {
      fieldsToVerify = ['customer.name', 'customer.phone', 'customer.email'];
    } else if (step === 2) {
      fieldsToVerify = [
        'shipping.region',
        'shipping.city',
        'shipping.method',
        ...(selectedMethod === 'courier' ? (['shipping.address'] as const) : []),
      ];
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
    if (productsQuery.isLoading || validItems.length === 0) return;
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
          address:
            values.shipping.method === 'pickup'
              ? t('checkout.delivery.pickupAddress')
              : values.shipping.address,
          method: values.shipping.method,
        },
        payment: values.payment,
        couponCode: coupon?.code,
        note: values.note,
      };

      const order = await api.createOrder(payload);
      const priceChanged = order.subtotal !== subtotal;

      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['product'] });
      void queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['admin'] });

      if (priceChanged) {
        toast.warning(t('checkout.errors.priceChanged'));
      }
      if (order.couponRejected) {
        toast.warning(t('toast.couponRejected'));
      } else if (!priceChanged) {
        toast.success(t('toast.orderPlaced'));
      }

      clearCart();
      clearCoupon();
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem(DRAFT_KEY);
      }

      navigate(`/order-confirmation/${order.id}`, {
        state: { phone: values.customer.phone, priceChanged },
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

      <div className="border-b border-lumex-mist pb-5">
        <h1 className="font-serif text-3xl font-semibold text-lumex-graphite sm:text-h1">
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
            <div className="rounded-lg border border-lumex-mist bg-white shadow-card overflow-hidden">
              <button
                type="button"
                onClick={() => setActiveStep(1)}
                className="flex w-full items-center justify-between gap-4 p-5 text-left font-heading text-lg font-bold text-lumex-graphite bg-white hover:bg-lumex-sand/50 transition-colors"
                aria-expanded={activeStep === 1}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={cn(
                      'flex size-7 shrink-0 items-center justify-center rounded-full text-small font-semibold transition-transform duration-200 motion-reduce:transition-none',
                      completedSteps.includes(1)
                        ? 'bg-lumex-mint-soft text-lumex-mint-deep'
                        : activeStep === 1
                          ? 'bg-lumex-mint text-lumex-graphite scale-110 ring-4 ring-lumex-mint/25 motion-reduce:scale-100'
                          : 'bg-lumex-mist text-lumex-stone',
                    )}
                  >
                    {completedSteps.includes(1) ? <Check className="size-4" /> : '1'}
                  </span>
                  <div className="min-w-0">
                    <span className="block">{t('checkout.steps.contact')}</span>
                    {activeStep !== 1 && completedSteps.includes(1) && (
                      <span className="block truncate font-sans text-caption font-normal text-lumex-stone">
                        {[watchedValues.customer?.name, watchedValues.customer?.phone].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </div>
                </div>
                {activeStep !== 1 && (
                  completedSteps.includes(1) ? (
                    <span className="shrink-0 font-sans text-small font-medium text-lumex-mint-deep underline underline-offset-4">
                      {t('account.addresses.edit')}
                    </span>
                  ) : (
                    <ChevronDown className="size-5 shrink-0 text-lumex-stone" />
                  )
                )}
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
                        className="font-medium text-lumex-mint-deep underline decoration-lumex-mint underline-offset-4 hover:text-lumex-graphite"
                      >
                        {t('checkout.changeAccount')}
                      </Link>
                    </div>
                  )}

                  <FieldWrapper
                    label={t('checkout.fields.name')}
                    htmlFor="checkout-name"
                    error={
                      errors.customer?.name
                        ? t(errors.customer.name.message || 'validation.required')
                        : undefined
                    }
                  >
                    <Input
                      id="checkout-name"
                      error={Boolean(errors.customer?.name)}
                      {...register('customer.name')}
                      placeholder={t('checkout.fields.name')}
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    label={t('checkout.fields.phone')}
                    htmlFor="checkout-phone"
                    error={
                      errors.customer?.phone
                        ? t(errors.customer.phone.message || 'validation.required')
                        : undefined
                    }
                  >
                    <Input
                      id="checkout-phone"
                      inputMode="tel"
                      autoComplete="tel"
                      error={Boolean(errors.customer?.phone)}
                      {...register('customer.phone')}
                      placeholder="+374..."
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    label={t('checkout.fields.email')}
                    htmlFor="checkout-email"
                    error={
                      errors.customer?.email
                        ? t(errors.customer.email.message || 'validation.required')
                        : undefined
                    }
                  >
                    <Input
                      id="checkout-email"
                      type="email"
                      autoComplete="email"
                      error={Boolean(errors.customer?.email)}
                      {...register('customer.email')}
                      placeholder="name@example.com"
                    />
                  </FieldWrapper>

                  <div className="flex justify-end pt-2">
                    <Button
                      type="button"
                      onClick={() => void handleStepComplete(1)}
                      className="bg-lumex-mint text-lumex-graphite hover:bg-lumex-mint-hover"
                    >
                      {t('common.next')}
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Step 2: Shipping */}
            <div className="rounded-lg border border-lumex-mist bg-white shadow-card overflow-hidden">
              <button
                type="button"
                onClick={() => setActiveStep(2)}
                className="flex w-full items-center justify-between gap-4 p-5 text-left font-heading text-lg font-bold text-lumex-graphite bg-white hover:bg-lumex-sand/50 transition-colors"
                aria-expanded={activeStep === 2}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={cn(
                      'flex size-7 shrink-0 items-center justify-center rounded-full text-small font-semibold transition-transform duration-200 motion-reduce:transition-none',
                      completedSteps.includes(2)
                        ? 'bg-lumex-mint-soft text-lumex-mint-deep'
                        : activeStep === 2
                          ? 'bg-lumex-mint text-lumex-graphite scale-110 ring-4 ring-lumex-mint/25 motion-reduce:scale-100'
                          : 'bg-lumex-mist text-lumex-stone',
                    )}
                  >
                    {completedSteps.includes(2) ? <Check className="size-4" /> : '2'}
                  </span>
                  <div className="min-w-0">
                    <span className="block">{t('checkout.steps.shipping')}</span>
                    {activeStep !== 2 && completedSteps.includes(2) && (
                      <span className="block truncate font-sans text-caption font-normal text-lumex-stone">
                        {selectedMethod === 'pickup'
                          ? t('checkout.delivery.pickup')
                          : [
                              regionObj ? getLocalized(regionObj.name, lang) : selectedRegionId,
                              watchedValues.shipping?.city,
                              watchedValues.shipping?.address,
                            ]
                              .filter(Boolean)
                              .join(', ')}
                      </span>
                    )}
                  </div>
                </div>
                {activeStep !== 2 && (
                  completedSteps.includes(2) ? (
                    <span className="shrink-0 font-sans text-small font-medium text-lumex-mint-deep underline underline-offset-4">
                      {t('account.addresses.edit')}
                    </span>
                  ) : (
                    <ChevronDown className="size-5 shrink-0 text-lumex-stone" />
                  )
                )}
              </button>

              {activeStep === 2 && (
                <div className="border-t border-lumex-mist p-6 space-y-4">
                  <FieldWrapper label={t('checkout.fields.method')}>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {SHIPPING_METHODS.map((m) => (
                        <label
                          key={m.id}
                          className={cn(
                            'flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors',
                            selectedMethod === m.id
                              ? 'border-lumex-mint bg-lumex-mint-soft/30'
                              : 'border-lumex-mist bg-white hover:border-lumex-stone',
                          )}
                        >
                          <input
                            type="radio"
                            value={m.id}
                            {...register('shipping.method')}
                            className="mt-1 accent-lumex-mint-deep"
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
                  </FieldWrapper>

                  {user && savedAddresses.length > 0 && (
                    <FieldWrapper
                      label={t('checkout.pickAddress')}
                      htmlFor="checkout-saved-address"
                    >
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
                        className="flex h-11 w-full rounded-md border border-lumex-mist bg-card px-3.5 py-2 text-small text-lumex-graphite shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint-deep focus-visible:ring-offset-2"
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
                    </FieldWrapper>
                  )}

                  <FieldWrapper
                    label={t('checkout.fields.region')}
                    htmlFor="checkout-region"
                  >
                    <select
                      id="checkout-region"
                      {...register('shipping.region')}
                      className="flex h-11 w-full rounded-md border border-lumex-mist bg-card px-3.5 py-2 text-small text-lumex-graphite shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint-deep focus-visible:ring-offset-2"
                    >
                      {regions.map((reg) => (
                        <option key={reg.id} value={reg.id}>
                          {getLocalized(reg.name, lang)} ({formatAmd(reg.shippingCost)}
                          {reg.freeAbove ? `, ${t('checkout.summary.free')} > ${formatAmd(reg.freeAbove)}` : ''})
                        </option>
                      ))}
                    </select>
                  </FieldWrapper>

                  <FieldWrapper
                    label={t('checkout.fields.city')}
                    htmlFor="checkout-city"
                  >
                    <Input
                      id="checkout-city"
                      {...register('shipping.city')}
                      placeholder={t('checkout.fields.city')}
                    />
                  </FieldWrapper>

                  {selectedMethod === 'courier' ? (
                    <FieldWrapper
                      label={t('checkout.fields.address')}
                      htmlFor="checkout-address"
                      error={
                        errors.shipping?.address
                          ? t(errors.shipping.address.message || 'validation.required')
                          : undefined
                      }
                    >
                      <Input
                        id="checkout-address"
                        autoComplete="street-address"
                        error={Boolean(errors.shipping?.address)}
                        {...register('shipping.address')}
                        placeholder={t('checkout.fields.address')}
                      />
                    </FieldWrapper>
                  ) : (
                    <div className="rounded-md border border-lumex-mist bg-lumex-sand p-4 text-small text-lumex-stone space-y-1">
                      <p className="font-semibold text-lumex-graphite">{t('checkout.delivery.pickup')}</p>
                      <p>{t('checkout.delivery.pickupAddress')}</p>
                    </div>
                  )}

                  <FieldWrapper
                    label={t('checkout.fields.note')}
                    htmlFor="checkout-note"
                  >
                    <Input id="checkout-note" {...register('note')} placeholder="..." />
                  </FieldWrapper>

                  <div className="flex justify-end pt-2">
                    <Button
                      type="button"
                      onClick={() => void handleStepComplete(2)}
                      className="bg-lumex-mint text-lumex-graphite hover:bg-lumex-mint-hover"
                    >
                      {t('common.next')}
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Step 3: Payment */}
            <div className="rounded-lg border border-lumex-mist bg-white shadow-card overflow-hidden">
              <button
                type="button"
                onClick={() => setActiveStep(3)}
                className="flex w-full items-center justify-between gap-4 p-5 text-left font-heading text-lg font-bold text-lumex-graphite bg-white hover:bg-lumex-sand/50 transition-colors"
                aria-expanded={activeStep === 3}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={cn(
                      'flex size-7 shrink-0 items-center justify-center rounded-full text-small font-semibold transition-transform duration-200 motion-reduce:transition-none',
                      completedSteps.includes(3)
                        ? 'bg-lumex-mint-soft text-lumex-mint-deep'
                        : activeStep === 3
                          ? 'bg-lumex-mint text-lumex-graphite scale-110 ring-4 ring-lumex-mint/25 motion-reduce:scale-100'
                          : 'bg-lumex-mist text-lumex-stone',
                    )}
                  >
                    {completedSteps.includes(3) ? <Check className="size-4" /> : '3'}
                  </span>
                  <div className="min-w-0">
                    <span className="block">{t('checkout.steps.payment')}</span>
                    {activeStep !== 3 && completedSteps.includes(3) && (
                      <span className="block truncate font-sans text-caption font-normal text-lumex-stone">
                        {PAYMENT_METHODS.find((p) => p.id === watchedValues.payment)
                          ? getLocalized(
                              PAYMENT_METHODS.find((p) => p.id === watchedValues.payment)!.label,
                              lang,
                            )
                          : watchedValues.payment}
                      </span>
                    )}
                  </div>
                </div>
                {activeStep !== 3 && (
                  completedSteps.includes(3) ? (
                    <span className="shrink-0 font-sans text-small font-medium text-lumex-mint-deep underline underline-offset-4">
                      {t('account.addresses.edit')}
                    </span>
                  ) : (
                    <ChevronDown className="size-5 shrink-0 text-lumex-stone" />
                  )
                )}
              </button>

              {activeStep === 3 && (
                <div className="border-t border-lumex-mist p-6 space-y-4">
                  <div className="space-y-3">
                    {PAYMENT_METHODS.map((p) => (
                      <label
                        key={p.id}
                        className={cn(
                          'flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors',
                          watchedValues.payment === p.id
                            ? 'border-lumex-mint bg-lumex-mint-soft/30'
                            : 'border-lumex-mist bg-white hover:border-lumex-stone',
                        )}
                      >
                        <input
                          type="radio"
                          value={p.id}
                          {...register('payment')}
                          className="mt-1 accent-lumex-mint-deep"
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
                      className="bg-lumex-mint text-lumex-graphite hover:bg-lumex-mint-hover"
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
                variant="obsidian"
                loading={submitting}
                disabled={
                  completedSteps.length < 3 ||
                  productsQuery.isLoading ||
                  validItems.length === 0
                }
                className="w-full font-semibold text-base h-14"
              >
                <span>
                  {t('checkout.submit')} (<Money amount={total} />)
                </span>
              </Button>
            </div>
          </form>
        </div>

        {/* Right Summary Column */}
        <div className="rounded-xl border border-lumex-mist/90 bg-white p-6 lumex-specular space-y-6 lg:sticky lg:top-24">
          <h2 className="font-serif text-2xl font-semibold text-lumex-graphite">
            {t('checkout.summary.subtotal')}
          </h2>

          <div className="max-h-72 overflow-y-auto overscroll-contain space-y-3 pr-1 divide-y divide-lumex-mist/50">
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

            <div className="flex items-center justify-between border-t-2 border-lumex-mint/40 pt-3 font-heading text-xl font-bold text-lumex-graphite">
              <span>{t('checkout.summary.total')}</span>
              <span className="font-mono text-price-lg text-lumex-graphite">
                <Money amount={total} />
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
