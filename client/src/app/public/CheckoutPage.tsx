import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useForm, type FieldPath, type SubmitErrorHandler } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowRight, Banknote, Check, ChevronDown, CreditCard, Info, Landmark, Store, Truck } from 'lucide-react';
import { toast } from 'sonner';
import { LUMEX_EASE, MOTION_DURATION, useLumexReducedMotion } from '../../lib/motion';
import { useCartValidation } from '../../hooks/useCommerce';
import { useCartStore } from '../../store/cartStore';
import { useCheckoutStore } from '../../store/checkoutStore';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import { useWishlistStore } from '../../store/wishlistStore';
import { useMyAddresses } from '../../hooks/useAddresses';
import { useCartCouponSync } from '../../hooks/useCartCouponSync';
import { useProductsByIds } from '../../hooks/useProducts';
import {
  useDeliveryNow,
  useDeliveryTranslate,
} from '../../hooks/useDelivery';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { useVirtualKeyboardOpen } from '../../hooks/useVirtualKeyboardOpen';
import { useWholesaleTier } from '../../hooks/useCustomerPricingGroup';
import { api } from '../../services/apiClient';
import {
  DEFAULT_SHIPPING_METHODS,
  isCourierMethod,
  PAYMENT_METHODS,
  REGIONS,
  SHIPPING_METHODS,
} from '../../lib/constants';
import {
  calculateShippingCost,
  computeIncludedVat,
  resolveCatalogPricing,
} from '../../lib/pricing';
import {
  cartHasSplitShipments,
  deliveryEstimateSignature,
  estimateCartDelivery,
  estimateDelivery,
  formatDeliveryLabel,
  resolveShippingMethodConfig,
} from '../../lib/delivery';
import { orderFormSchema, type OrderFormValues } from '../../lib/validation';
import { formatAmd, getLocalized, cn } from '../../lib/utils';
import { invalidateDomain } from '../../lib/queryKeys';
import { confirmationTotal, placeBackendOrder } from '../../lib/backendCheckout';
import { usePageSeo } from '../../lib/seo';
import { ApiError, type Locale, type PublicProduct } from '../../services/types';
import { PromisedDates } from '../../components/delivery/PromisedDates';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { ErrorState } from '../../components/common/ErrorState';
import { LumexImage } from '../../components/common/LumexImage';
import { Money } from '../../components/common/Money';
import { CollapseRegion, PresenceFade } from '../../components/common/MotionPrimitives';
import { Stepper } from '../../components/common/Stepper';

const DRAFT_KEY = 'lumex_checkout_draft';

export function CheckoutPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const prefersReduced = useLumexReducedMotion();
  const lang = useUiStore((s) => s.lang) as Locale;
  const user = useAuthStore((s) => s.user);
  const setAuth = useAuthStore((s) => s.setAuth);

  usePageSeo({
    title: t('checkout.title'),
    description: t('pages.homeSeoDesc'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  const items = useCartStore((s) => s.items);
  const clearCart = useCartStore((s) => s.clear);
  const storedCoupon = useCheckoutStore((s) => s.coupon);
  const clearCoupon = useCheckoutStore((s) => s.clearCoupon);

  const [activeStep, setActiveStep] = useState<1 | 2 | 3>(1);
  const [completedSteps, setCompletedSteps] = useState<number[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [createAccount, setCreateAccount] = useState(false);
  const [accountPassword, setAccountPassword] = useState('');
  const [accountPasswordError, setAccountPasswordError] = useState<string | null>(
    null,
  );
  const [mobileSummaryOpen, setMobileSummaryOpen] = useState(false);
  const keyboardOpen = useVirtualKeyboardOpen();
  const orderCompletedRef = useRef(false);
  const submissionRef = useRef(false);
  const idempotencyKeyRef = useRef<string>(crypto.randomUUID());
  // Backend mode: the server re-quoted to a materially different total; the next
  // submit acknowledges it under the SAME idempotency key (Backend V6 §15).
  const priceConfirmedRef = useRef(false);
  const step2HeaderRef = useRef<HTMLButtonElement | null>(null);
  const step3HeaderRef = useRef<HTMLButtonElement | null>(null);
  const reviewSubmitRef = useRef<HTMLButtonElement | null>(null);

  const cartSignature = items
    .map((i) => `${i.productId}:${i.variantId ?? ''}:${i.qty}`)
    .join('|');

  useEffect(() => {
    idempotencyKeyRef.current = crypto.randomUUID();
  }, [cartSignature]);

  const addressesQuery = useMyAddresses();
  const savedAddresses = addressesQuery.data ?? [];
  const { data: settings } = useStoreSettings();
  const wholesaleTier = useWholesaleTier();
  const regions =
    settings?.regions && settings.regions.length > 0 ? settings.regions : REGIONS;

  const shippingMethodConfigs =
    settings?.shippingMethods && settings.shippingMethods.length > 0
      ? settings.shippingMethods
      : DEFAULT_SHIPPING_METHODS;

  const visibleShippingMethods = useMemo(() => {
    const enabledSet = new Set(
      shippingMethodConfigs.filter((m) => m.enabled).map((m) => m.id),
    );
    const filtered = SHIPPING_METHODS.filter((m) =>
      enabledSet.has(m.id as 'yerevan_courier' | 'regions_courier' | 'pickup'),
    );
    return filtered.length > 0 ? filtered : SHIPPING_METHODS;
  }, [shippingMethodConfigs]);

  const visiblePaymentMethods = useMemo(() => {
    const enabled = settings?.enabledPaymentMethods;
    if (!enabled || enabled.length === 0) return PAYMENT_METHODS;
    const set = new Set(enabled);
    const filtered = PAYMENT_METHODS.filter((m) => set.has(m.id));
    return filtered.length > 0 ? filtered : PAYMENT_METHODS;
  }, [settings?.enabledPaymentMethods]);

  const cartProductIds = useMemo(
    () => items.map((i) => i.productId),
    [items],
  );
  const productsQuery = useProductsByIds(cartProductIds);
  const validationQuery = useCartValidation(items);

  const allProducts = productsQuery.data ?? [];
  const productsById = Object.fromEntries(allProducts.map((p) => [p.id, p]));

  const validationIssues = validationQuery.data?.issues ?? [];
  const priceChangeIssues = validationIssues.filter(
    (issue) => issue.type === 'price_changed',
  );
  const hasBlockingIssues = validationIssues.some(
    (issue) =>
      issue.type === 'unavailable' ||
      issue.type === 'out_of_stock' ||
      issue.type === 'qty_reduced',
  );

  const validItems = items.filter((i) => {
    const p = productsById[i.productId];
    if (!p || !p.active) return false;
    const variant = i.variantId
      ? p.variants?.find((v) => v.id === i.variantId)
      : undefined;
    if (variant && typeof variant.stock === 'number') return variant.stock > 0;
    // Zero stock is still sellable when the store allows pre-orders.
    return estimateDelivery(
      p,
      i.qty,
      visibleShippingMethods[0]?.id ?? 'yerevan_courier',
      null,
      undefined,
      settings,
    ).available;
  });

  useEffect(() => {
    if (items.length === 0 && !orderCompletedRef.current) {
      toast.info(t('checkout.errors.emptyCart'));
      navigate('/cart', { replace: true });
    }
  }, [items.length, navigate, t]);

  const initialDraft = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const savedDraft = sessionStorage.getItem(DRAFT_KEY);
    if (!savedDraft) return null;
    try {
      const parsed: unknown = JSON.parse(savedDraft);
      return parsed && typeof parsed === 'object'
        ? (parsed as Partial<OrderFormValues>)
        : null;
    } catch {
      sessionStorage.removeItem(DRAFT_KEY);
      return null;
    }
  }, []);

  const defaultCity = t('purchase.defaultCity');
  const defaultShippingMethod =
    visibleShippingMethods[0]?.id ?? 'yerevan_courier';
  const defaultPaymentMethod =
    visiblePaymentMethods[0]?.id ?? 'cash_on_delivery';

  const {
    register,
    handleSubmit,
    watch,
    getValues,
    setValue,
    setFocus,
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
        street: '',
        building: '',
        apartment: '',
        address: '',
        notes: '',
        method: defaultShippingMethod,
      },
      payment: defaultPaymentMethod,
      couponCode: storedCoupon?.code || '',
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

  const { subtotal, wholesaleSavings } = validItems.reduce(
    (acc, item) => {
      const p = productsById[item.productId];
      if (!p) return acc;
      const variant = item.variantId
        ? p.variants?.find((v) => v.id === item.variantId)
        : undefined;
      const delta = variant?.priceDelta ?? 0;
      // p.price is already resolved server-side (promotion applied); re-running
      // the catalog resolver only applies the wholesale tier once on top.
      const baseUnit = Math.max(10, p.price + delta);
      const tieredUnit = Math.max(
        10,
        resolveCatalogPricing(p, Date.now(), wholesaleTier ? { ...wholesaleTier, qty: item.qty } : undefined).price + delta,
      );
      return {
        subtotal: acc.subtotal + tieredUnit * item.qty,
        wholesaleSavings: acc.wholesaleSavings + (baseUnit - tieredUnit) * item.qty,
      };
    },
    { subtotal: 0, wholesaleSavings: 0 },
  );

  // Run D: wholesale minimum-order gate for tagged customers.
  const wholesaleMinOrder = settings?.wholesaleMinOrderValue;
  const belowWholesaleMin =
    Boolean(wholesaleTier?.group) &&
    typeof wholesaleMinOrder === 'number' &&
    wholesaleMinOrder > 0 &&
    subtotal < wholesaleMinOrder;

  const selectedRegionId = watchedValues.shipping?.region || 'yerevan';
  const selectedMethod = watchedValues.shipping?.method || defaultShippingMethod;
  const selectedPayment = watchedValues.payment || defaultPaymentMethod;
  const regionObj = regions.find((r) => r.id === selectedRegionId);

  // ---------------- delivery promise (single calculation source) ----------------
  const deliveryNow = useDeliveryNow();
  const deliveryTranslate = useDeliveryTranslate();

  const deliveryLines = useMemo(() => {
    const lines: { product: PublicProduct; quantity: number }[] = [];
    for (const item of validItems) {
      const p = productsById[item.productId];
      if (p) lines.push({ product: p, quantity: item.qty });
    }
    return lines;
  }, [validItems, productsById]);

  const cartPromise = useMemo(
    () =>
      estimateCartDelivery(
        deliveryLines,
        resolveShippingMethodConfig(selectedMethod, settings),
        selectedRegionId,
        deliveryNow,
        settings,
      ),
    [deliveryLines, selectedMethod, selectedRegionId, deliveryNow, settings],
  );
  const cartPromiseLabel = cartPromise
    ? formatDeliveryLabel(cartPromise, deliveryTranslate, lang)
    : '';

  // Per-line windows, shown inside the order summary next to each item.
  const lineLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of validItems) {
      const p = productsById[item.productId];
      if (!p) continue;
      const estimate = estimateDelivery(
        p,
        item.qty,
        selectedMethod,
        selectedRegionId,
        deliveryNow,
        settings,
      );
      map.set(
        `${item.productId}::${item.variantId ?? ''}`,
        formatDeliveryLabel(estimate, deliveryTranslate, lang),
      );
    }
    return map;
  }, [
    validItems,
    productsById,
    selectedMethod,
    selectedRegionId,
    deliveryNow,
    settings,
    deliveryTranslate,
    lang,
  ]);

  // Admin-controlled partial fulfilment: lines with different promises may be
  // delivered in separate parcels — only stated when the store allows it.
  const hasSplitShipments = useMemo(
    () =>
      cartHasSplitShipments(
        settings?.delivery?.splitShipments,
        deliveryLines.map((line) => {
          const estimate = estimateDelivery(
            line.product,
            line.quantity,
            selectedMethod,
            selectedRegionId,
            deliveryNow,
            settings,
          );
          return {
            available: estimate.available,
            signature: deliveryEstimateSignature(estimate),
          };
        }),
      ),
    [settings, deliveryLines, selectedMethod, selectedRegionId, deliveryNow],
  );

  // Each method gets its own honest window so the choice is comparable.
  const methodEstimates = useMemo(() => {
    const map = new Map<string, { label: string; available: boolean }>();
    for (const m of visibleShippingMethods) {
      const estimate = estimateCartDelivery(
        deliveryLines,
        resolveShippingMethodConfig(m.id, settings),
        selectedRegionId,
        deliveryNow,
        settings,
      );
      if (estimate) {
        map.set(m.id, {
          label: formatDeliveryLabel(estimate, deliveryTranslate, lang),
          available: estimate.available,
        });
      }
    }
    return map;
  }, [
    visibleShippingMethods,
    deliveryLines,
    selectedRegionId,
    deliveryNow,
    settings,
    deliveryTranslate,
    lang,
  ]);

  const promiseSnapshotRef = useRef<{ sig: string; label: string } | null>(null);
  const [promiseChange, setPromiseChange] = useState<{
    from: string;
    to: string;
  } | null>(null);

  // Re-validation notice: if an admin changes stock, lead time or shipping rules
  // while this checkout is open, the promise updates and we tell the customer.
  useEffect(() => {
    if (!cartPromise || !cartPromiseLabel) return;
    const sig = deliveryEstimateSignature(cartPromise);
    const previous = promiseSnapshotRef.current;
    if (previous && previous.sig !== sig) {
      setPromiseChange({ from: previous.label, to: cartPromiseLabel });
    }
    promiseSnapshotRef.current = { sig, label: cartPromiseLabel };
  }, [cartPromise, cartPromiseLabel]);

  useEffect(() => {
    if (
      visibleShippingMethods.length > 0 &&
      !visibleShippingMethods.some((m) => m.id === selectedMethod)
    ) {
      setValue('shipping.method', visibleShippingMethods[0].id, {
        shouldValidate: true,
      });
    }
  }, [visibleShippingMethods, selectedMethod, setValue]);

  useEffect(() => {
    if (
      visiblePaymentMethods.length > 0 &&
      !visiblePaymentMethods.some((m) => m.id === selectedPayment)
    ) {
      setValue('payment', visiblePaymentMethods[0].id, {
        shouldValidate: true,
      });
    }
  }, [visiblePaymentMethods, selectedPayment, setValue]);

  const { cost: shippingCost } = calculateShippingCost({
    method: selectedMethod,
    regionId: selectedRegionId,
    subtotal,
    settings,
  });

  const { coupon, discount } = useCartCouponSync({
    subtotal,
    productsReady: productsQuery.isSuccess,
  });
  const total = Math.max(0, subtotal - discount + shippingCost);
  const vatRate = settings?.vatRate ?? 20;
  const vatAmount = computeIncludedVat(total, vatRate);

  const handleStepComplete = async (step: 1 | 2 | 3) => {
    let fieldsToVerify: FieldPath<OrderFormValues>[] = [];
    if (step === 1) {
      fieldsToVerify = ['customer.name', 'customer.phone', 'customer.email'];
    } else if (step === 2) {
      fieldsToVerify = [
        'shipping.region',
        'shipping.city',
        'shipping.method',
        ...(isCourierMethod(selectedMethod)
          ? (['shipping.street', 'shipping.building', 'shipping.address'] as const)
          : []),
      ];
    } else {
      fieldsToVerify = ['payment'];
    }

    const isValid = await trigger(fieldsToVerify, { shouldFocus: true });
    if (isValid) {
      if (!completedSteps.includes(step)) {
        setCompletedSteps((prev) => [...prev, step]);
      }
      if (step === 1) {
        setActiveStep(2);
        window.requestAnimationFrame(() => step2HeaderRef.current?.focus({ preventScroll: true }));
      } else if (step === 2) {
        setActiveStep(3);
        window.requestAnimationFrame(() => step3HeaderRef.current?.focus({ preventScroll: true }));
      } else {
        window.requestAnimationFrame(() => reviewSubmitRef.current?.focus({ preventScroll: true }));
      }
    }
  };

  const onSubmit = async (values: OrderFormValues) => {
    if (submissionRef.current || orderCompletedRef.current || productsQuery.isFetching || productsQuery.isError || validItems.length === 0 || hasBlockingIssues) {
      return;
    }

    setAccountPasswordError(null);
    let activeUserId = user?.id;

    if (!user && createAccount) {
      if (!values.customer.email?.trim()) {
        setServerError(t('validation.emailInvalid'));
        setActiveStep(1);
        return;
      }
      if (accountPassword.length < 8) {
        setAccountPasswordError(t('validation.passwordMin'));
        setActiveStep(1);
        return;
      }
    }

    submissionRef.current = true;
    setSubmitting(true);
    setServerError(null);

    try {
      if (!user && createAccount && values.customer.email?.trim()) {
        const reg = await api.register({
          name: values.customer.name.trim(),
          email: values.customer.email.trim(),
          phone: values.customer.phone.trim(),
          password: accountPassword,
        });
        setAuth(reg.user, reg.token);
        useCartStore.getState().mergeGuestCart(reg.user.id);
        void useWishlistStore.getState().mergeOnLogin(reg.user.id).catch(() => {});
        activeUserId = reg.user.id;
      }

      const structuredParts = [
        values.shipping.street?.trim(),
        values.shipping.building?.trim(),
        values.shipping.apartment?.trim(),
      ].filter(Boolean);

      const composedAddress =
        values.shipping.method === 'pickup'
          ? t('checkout.delivery.pickupAddress')
          : structuredParts.join(', ') || values.shipping.address.trim();

      if (api.commerceApi.isBackend()) {
        if (activeUserId) {
          // A freshly registered shopper inherits the guest server cart (§07).
          await api.commerceApi.mergeGuestCart().catch(() => undefined);
        }
        const isPickup = values.shipping.method === 'pickup';
        const placed = await placeBackendOrder({
          lines: validItems.map((i) => ({ productId: i.productId, variantId: i.variantId, qty: i.qty })),
          productsById,
          couponCode: coupon?.code,
          contact: values.customer,
          deliveryMethod: values.shipping.method,
          paymentMethod: values.payment,
          address: isPickup
            ? null
            : {
                region: values.shipping.region,
                city: values.shipping.city,
                street: values.shipping.street?.trim() || composedAddress,
                building: values.shipping.building?.trim(),
                apartment: values.shipping.apartment?.trim(),
                deliveryInstructions: values.shipping.notes?.trim(),
              },
          customerNote: values.note,
          idempotencyKey: idempotencyKeyRef.current,
          confirmed: priceConfirmedRef.current,
        });
        const order = placed.order;
        const priceChanged = order.subtotal !== subtotal;

        invalidateDomain(queryClient, 'orderChanged', { entityId: order.id });
        orderCompletedRef.current = true;
        priceConfirmedRef.current = false;
        idempotencyKeyRef.current = crypto.randomUUID();
        clearCart();
        clearCoupon();
        if (typeof window !== 'undefined') {
          sessionStorage.removeItem(DRAFT_KEY);
        }
        toast.success(t('toast.orderPlaced'));
        // No payment simulator against the real backend: online providers stay
        // disabled server-side until their contracts and credentials exist.
        navigate(`/order-confirmation/${order.id}`, {
          state: { trackingToken: placed.trackingToken, priceChanged },
        });
        return;
      }

      const payload = {
        ...(activeUserId ? { userId: activeUserId } : {}),
        items: validItems.map((i) => ({
          productId: i.productId,
          ...(i.variantId ? { variantId: i.variantId } : {}),
          qty: i.qty,
        })),
        customer: values.customer,
        shipping: {
          region: values.shipping.region,
          city: values.shipping.city,
          street: values.shipping.street?.trim() || undefined,
          building: values.shipping.building?.trim() || undefined,
          apartment: values.shipping.apartment?.trim() || undefined,
          address: composedAddress,
          notes: values.shipping.notes?.trim() || undefined,
          method: values.shipping.method,
        },
        payment: values.payment,
        couponCode: coupon?.code,
        note: values.note,
        idempotencyKey: idempotencyKeyRef.current,
      };

      const order = await api.createOrder(payload);
      const priceChanged = order.subtotal !== subtotal;

      invalidateDomain(queryClient, 'orderChanged', { entityId: order.id });

      orderCompletedRef.current = true;
      idempotencyKeyRef.current = crypto.randomUUID();
      clearCart();
      clearCoupon();
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem(DRAFT_KEY);
      }

      const selectedPaymentMeta = PAYMENT_METHODS.find(
        (m) => m.id === values.payment,
      );
      if (selectedPaymentMeta?.isOnline) {
        navigate(`/payment-simulator/${order.id}`, {
          state: { phone: values.customer.phone, priceChanged },
        });
        return;
      }

      if (priceChanged) {
        toast.warning(t('checkout.errors.priceChanged'));
      }
      if (order.couponRejected) {
        toast.warning(t('toast.couponRejected'));
      } else if (!priceChanged) {
        toast.success(t('toast.orderPlaced'));
      }

      navigate(`/order-confirmation/${order.id}`, {
        state: { phone: values.customer.phone, priceChanged },
      });
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.code === 'OUT_OF_STOCK') {
          setServerError(t('checkout.errors.outOfStock'));
          toast.error(t('checkout.errors.outOfStock'));
        } else if (err.code === 'WHOLESALE_MIN_ORDER') {
          const msg = t('checkout.errors.wholesaleMinOrder');
          setServerError(msg);
          toast.error(msg);
        } else if (err.code === 'CONFIRMATION_REQUIRED') {
          const newTotal = confirmationTotal(err.details);
          priceConfirmedRef.current = true;
          const msg = newTotal !== null
            ? t('checkout.errors.confirmNewTotal', { total: formatAmd(newTotal) })
            : t('checkout.errors.priceChanged');
          setServerError(msg);
          toast.warning(msg);
        } else if (err.code === 'PAYMENT_METHOD_INVALID') {
          const msg = t('checkout.errors.paymentUnavailable');
          setServerError(msg);
          toast.error(msg);
          setActiveStep(3);
        } else if (err.code === 'DELIVERY_ADDRESS_REQUIRED' || err.code === 'DELIVERY_UNAVAILABLE') {
          const msg = t('checkout.errors.deliveryUnavailable');
          setServerError(msg);
          toast.error(msg);
          setActiveStep(2);
        } else if (err.code === 'COUPON_AUTH_REQUIRED') {
          const msg = t('checkout.errors.couponAuthRequired');
          setServerError(msg);
          toast.error(msg);
        } else if (err.code === 'CART_LINE_UNRESOLVED' || err.code === 'NOT_FOUND') {
          const msg = t('checkout.errors.itemUnavailable');
          setServerError(msg);
          toast.error(msg);
        } else if (err.code === 'EMAIL_EXISTS') {
          const msg = t('auth.register.errors.emailTaken');
          setServerError(msg);
          toast.error(msg);
        } else if (err.code === 'PHONE_EXISTS') {
          const msg = t('auth.register.errors.phoneTaken');
          setServerError(msg);
          toast.error(msg);
        } else {
          setServerError(err.message || t('common.error'));
          toast.error(err.message || t('common.error'));
        }
      } else {
        setServerError(t('common.error'));
        toast.error(t('common.error'));
      }
    } finally {
      submissionRef.current = false;
      setSubmitting(false);
    }
  };

  const onInvalid: SubmitErrorHandler<OrderFormValues> = (fieldErrors) => {
    let field: FieldPath<OrderFormValues> | undefined;
    if (fieldErrors.customer) {
      setActiveStep(1);
      field = fieldErrors.customer.name ? 'customer.name' : fieldErrors.customer.phone ? 'customer.phone' : 'customer.email';
    } else if (fieldErrors.shipping) {
      setActiveStep(2);
      const shippingFields = ['region', 'city', 'street', 'building', 'apartment', 'address', 'notes', 'method'] as const;
      const name = shippingFields.find((key) => fieldErrors.shipping?.[key]);
      if (name) field = `shipping.${name}`;
    } else if (fieldErrors.payment) {
      setActiveStep(3);
      field = 'payment';
    } else if (fieldErrors.note) {
      setActiveStep(2);
      field = 'note';
    }
    if (field) {
      const target = field;
      window.requestAnimationFrame(() => setFocus(target));
    }
  };

  const stepMeta = [
    { step: 1 as const, label: t('checkout.steps.contact') },
    { step: 2 as const, label: t('checkout.steps.shipping') },
    { step: 3 as const, label: t('checkout.steps.payment') },
  ];

  const summaryBody = (
    <>
      <div className="max-h-72 space-y-3 divide-y divide-border-subtle overflow-y-auto overscroll-contain pr-1">
        {validItems.map((item) => {
          const p = productsById[item.productId];
          if (!p) return null;
          const name = getLocalized(p.name, lang);
          const variant = item.variantId
            ? p.variants?.find((v) => v.id === item.variantId)
            : undefined;
          const unitPrice = Math.max(
            10,
            resolveCatalogPricing(p, Date.now(), wholesaleTier ? { ...wholesaleTier, qty: item.qty } : undefined).price +
              (variant?.priceDelta ?? 0),
          );
          return (
            <div
              key={`${item.productId}::${item.variantId ?? ''}`}
              className="flex flex-wrap items-start gap-3 pt-3 first:pt-0"
            >
              <div className="size-14 shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface-muted p-1">
                <LumexImage
                  src={p.images[0] || ''}
                  alt={name}
                  fit="contain"
                  sizes="56px"
                  className="size-full"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p title={name} className="line-clamp-2 break-words text-small font-medium text-ink">
                  {name}
                </p>
                {variant && (
                  <p className="break-words text-caption text-ink-muted">
                    {getLocalized(variant.label, lang)}
                  </p>
                )}
                <p className="text-caption text-ink-muted tabular-nums">
                  {t('cart.qtyTimes', { count: item.qty })}
                </p>
                {lineLabels.get(`${item.productId}::${item.variantId ?? ''}`) && (
                  <p className="text-caption text-ink-muted">
                    {t('delivery.cart.lineEstimate', {
                      label: lineLabels.get(
                        `${item.productId}::${item.variantId ?? ''}`,
                      ),
                    })}
                  </p>
                )}
              </div>
              <Money
                amount={unitPrice * item.qty}
                className="ml-auto shrink-0 text-small font-bold text-ink"
              />
            </div>
          );
        })}
      </div>

      <div className="space-y-3 border-t border-border-subtle pt-4 text-small">
        <div className="flex items-center justify-between text-ink-muted">
          <span>{t('checkout.summary.subtotal')}</span>
          <span className="font-semibold text-ink">
            <Money amount={subtotal} />
          </span>
        </div>

        {coupon && (
          <div className="flex items-center justify-between text-lime-700">
            <span>
              {t('checkout.summary.discount')} ({coupon.code})
            </span>
            <span className="font-semibold">
              - <Money amount={discount} />
            </span>
          </div>
        )}

        {wholesaleTier?.group && wholesaleSavings > 0 && (
          <div
            data-testid="checkout-wholesale-discount"
            className="flex items-center justify-between text-ink-muted"
          >
            <span>{t('checkout.summary.wholesale', { percent: wholesaleTier.group === 'vip' ? (settings?.vipDiscountPercent ?? 0) : (settings?.wholesaleDiscountPercent ?? 0) })}</span>
            <span className="font-semibold text-lime-700">
              - <Money amount={wholesaleSavings} />
            </span>
          </div>
        )}

        {belowWholesaleMin && (
          <p
            data-testid="checkout-wholesale-min-order"
            className="text-caption font-semibold text-amber-800"
          >
            {t('checkout.summary.wholesaleMinOrder', {
              remaining: formatAmd((wholesaleMinOrder ?? 0) - subtotal),
            })}
          </p>
        )}

        <div className="flex items-center justify-between text-ink-muted">
          <span>{t('checkout.summary.shipping')}</span>
          <span className="font-semibold text-ink">
            {shippingCost === 0 ? (
              t('checkout.summary.free')
            ) : (
              <Money amount={shippingCost} />
            )}
          </span>
        </div>

        {cartPromiseLabel && (
          <div
            data-testid="checkout-delivery-estimate"
            className="space-y-2 rounded-control border border-border-subtle bg-surface-muted px-3 py-3"
          >
            <span className="inline-flex min-w-0 items-center gap-2 text-ink-muted">
              <Truck className="size-4 shrink-0" aria-hidden="true" />
              <span>{t('delivery.checkout.deliveryEstimate')}</span>
            </span>
            <span className="block">
              <span className="block font-semibold text-ink">{cartPromiseLabel}</span>
              <PromisedDates
                minDate={cartPromise?.minDate}
                maxDate={cartPromise?.maxDate}
              />
            </span>
          </div>
        )}

        {hasSplitShipments && (
          <p
            data-testid="checkout-split-shipments"
            className="text-caption text-ink-muted"
          >
            {t('delivery.product.splitShipmentsNote')}
          </p>
        )}

        {promiseChange && (
          <div
            data-testid="checkout-delivery-changed"
            className="flex items-start gap-2 rounded-control border border-status-warning/35 bg-status-warning/10 px-3 py-2 text-small text-ink"
          >
            <AlertTriangle
              className="mt-1 size-4 shrink-0 text-status-warning"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="font-semibold">{t('delivery.cart.estimateChanged')}</p>
              <p className="text-caption text-ink-muted">
                {t('delivery.cart.estimateChangedBody', {
                  from: promiseChange.from,
                  to: promiseChange.to,
                })}
              </p>
            </div>
          </div>
        )}

        <div aria-live="polite" className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border-subtle pt-4">
          <span className="text-small font-semibold text-ink-muted">{t('checkout.summary.total')}</span>
          <span className="text-price-lg text-ink">
            <Money amount={total} />
          </span>
        </div>

        <p className="text-caption text-ink-muted">
          {t('cartExtra.vatIncludedNotice', {
            rate: vatRate,
            amount: formatAmd(vatAmount),
          })}
        </p>
      </div>
    </>
  );

  return (
    <div className="lumex-purchase-form min-w-0 space-y-6 pb-28 lg:pb-0">
      <Breadcrumbs
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: t('cart.title'), to: '/cart' },
          { label: t('checkout.title') },
        ]}
      />

      <div className="flex flex-col gap-4 border-b border-border-subtle pb-5 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h1 className="font-heading text-h1 font-bold text-ink">
            {t('checkout.title')}
          </h1>
          <span className="shrink-0 whitespace-nowrap text-caption font-semibold text-lime-700 tabular-nums sm:hidden">
            {t('checkout.stepCounter', { current: activeStep, total: 3 })}
          </span>
        </div>

        <Stepper
          ariaLabel={t('checkout.title')}
          activeId={activeStep}
          onStepClick={(id) => setActiveStep(Number(id) as 1 | 2 | 3)}
          steps={stepMeta.map((item) => ({
            id: item.step,
            label: item.label,
            done: completedSteps.includes(item.step),
          }))}
        />
      </div>

      {/* Mobile / Tablet Collapsible Order Summary Accordion */}
      <div className="overflow-hidden rounded-card border border-border-default bg-surface-muted lg:hidden">
        <button
          type="button"
          onClick={() => setMobileSummaryOpen((prev) => !prev)}
          aria-expanded={mobileSummaryOpen}
          aria-controls="checkout-mobile-summary"
          className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-4 text-left transition-colors duration-(--motion-button) hover:bg-surface-muted/60 motion-reduce:transition-none"
        >
          <span className="flex items-center gap-2 text-small font-semibold text-ink">
            <span>{t('purchase.summaryTitle')}</span>
            <span className="rounded-full bg-surface-muted px-2 py-1 text-micro font-bold text-ink-muted tabular-nums">
              {validItems.reduce((count, item) => count + item.qty, 0)}
            </span>
          </span>
          <span className="flex items-center gap-2">
            <Money amount={total} className="text-price font-extrabold text-ink" />
            <ChevronDown
              className={cn(
                'size-5 text-ink-muted transition-transform duration-(--motion-hover) motion-reduce:transition-none',
                mobileSummaryOpen && 'rotate-180',
              )}
              aria-hidden="true"
            />
          </span>
        </button>
        <CollapseRegion open={mobileSummaryOpen} id="checkout-mobile-summary">
          <div className="space-y-4 border-t border-border-subtle p-4">
            {summaryBody}
          </div>
        </CollapseRegion>
      </div>

      {hasBlockingIssues && (
        <div
          data-testid="checkout-blocking-issues"
          className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-status-warning/40 bg-status-warning/10 p-4 text-small text-ink"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="size-5 shrink-0 text-lumex-warning-text" aria-hidden="true" />
            <span>{t('checkout.errors.outOfStock')}</span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            nativeButton={false}
            render={<Link to="/cart" />}
          >
            {t('cart.openPage')}
          </Button>
        </div>
      )}

      {!hasBlockingIssues && priceChangeIssues.length > 0 && (
        <div
          data-testid="checkout-price-changed-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-status-warning/40 bg-status-warning/10 p-4 text-small text-ink"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="size-5 shrink-0 text-lumex-warning-text" aria-hidden="true" />
            <span>{t('checkoutExtra.liveNoticeUpdated')}</span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            nativeButton={false}
            render={<Link to="/cart" />}
          >
            {t('cart.openPage')}
          </Button>
        </div>
      )}

      {productsQuery.isError && <ErrorState onRetry={() => void productsQuery.refetch()} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start xl:grid-cols-[minmax(0,1fr)_380px] xl:gap-8">
        <div className="min-w-0 space-y-4">
          <PresenceFade show={Boolean(serverError)} itemKey="checkout-server-error">
            {serverError && (
              <div
                role="alert"
                aria-live="assertive"
                className="flex items-start gap-3 rounded-card border border-status-danger/30 bg-status-danger/10 p-4 text-small font-medium text-lumex-error-text"
              >
                <AlertTriangle className="mt-1 size-4 shrink-0 text-status-danger" aria-hidden="true" />
                <span>{serverError}</span>
              </div>
            )}
          </PresenceFade>

          <form
            onSubmit={handleSubmit(onSubmit, onInvalid)}
            aria-busy={submitting}
            className="space-y-4"
          >
            {/* Step 1: Contact */}
            <div className="overflow-hidden rounded-card border border-border-default bg-surface">
              <button
                type="button"
                onClick={() => setActiveStep(1)}
                className="flex w-full items-center justify-between gap-4 bg-surface p-5 text-left font-heading text-h4 font-bold text-ink transition-colors duration-(--motion-button) hover:bg-surface-muted/50 motion-reduce:transition-none"
                aria-expanded={activeStep === 1}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={cn(
                      'flex size-8 shrink-0 items-center justify-center rounded-small text-caption font-bold tabular-nums transition-colors duration-(--motion-button) motion-reduce:transition-none',
                      completedSteps.includes(1)
                        ? 'bg-surface-select text-ink'
                        : activeStep === 1
                          ? 'bg-lime-400 text-graphite-900'
                          : 'bg-surface-muted text-ink-muted',
                    )}
                  >
                    {completedSteps.includes(1) ? <Check className="size-4" aria-hidden="true" /> : '1'}
                  </span>
                  <div className="min-w-0">
                    <span className="block">{t('checkout.steps.contact')}</span>
                    {activeStep !== 1 && completedSteps.includes(1) && (
                      <span className="block truncate font-sans text-caption font-normal text-ink-muted">
                        {[watchedValues.customer?.name, watchedValues.customer?.phone]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    )}
                  </div>
                </div>
                {activeStep !== 1 &&
                  (completedSteps.includes(1) ? (
                    <span className="shrink-0 font-sans text-small font-semibold text-lime-700 underline underline-offset-4">
                      {t('account.addresses.edit')}
                    </span>
                  ) : (
                    <ChevronDown className="size-5 shrink-0 text-ink-muted" aria-hidden="true" />
                  ))}
              </button>

              <CollapseRegion open={activeStep === 1} initial={false} keepMounted>
                <div className="space-y-4 border-t border-border-subtle p-4 sm:p-6">
                  {user && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border-subtle bg-surface-muted px-4 py-3 text-small">
                      <span className="text-ink">
                        {t('checkout.loggedInAs', { email: user.email })}
                      </span>
                      <Link
                        to="/login?next=/checkout"
                        className="inline-flex min-h-11 items-center font-semibold text-lime-700 underline decoration-lime-700 underline-offset-4 hover:text-ink"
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
                      autoComplete="name"
                      error={Boolean(errors.customer?.name)}
                      aria-describedby={errors.customer?.name ? 'checkout-name-error' : undefined}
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
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      error={Boolean(errors.customer?.phone)}
                      aria-describedby={errors.customer?.phone ? 'checkout-phone-error' : undefined}
                      {...register('customer.phone')}
                      placeholder={t('purchase.phonePlaceholder')}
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
                      inputMode="email"
                      autoComplete="email"
                      error={Boolean(errors.customer?.email)}
                      aria-describedby={errors.customer?.email ? 'checkout-email-error' : undefined}
                      {...register('customer.email')}
                      placeholder={t('purchase.emailPlaceholder')}
                    />
                  </FieldWrapper>

                  {!user && (
                    <div className="space-y-3 rounded-control border border-border-subtle bg-surface-muted p-4">
                      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-small font-medium text-ink">
                        <input
                          type="checkbox"
                          checked={createAccount}
                          onChange={(e) => {
                            setCreateAccount(e.target.checked);
                            if (!e.target.checked) setAccountPasswordError(null);
                          }}
                          className="accent-lime-700"
                        />
                        <span>{t('checkoutExtra.createAccountCheck')}</span>
                      </label>
                      {createAccount && (
                        <FieldWrapper
                          label={t('checkoutExtra.createAccountPassword')}
                          htmlFor="checkout-create-password"
                          error={accountPasswordError ?? undefined}
                        >
                          <Input
                            id="checkout-create-password"
                            type="password"
                            autoComplete="new-password"
                            value={accountPassword}
                            onChange={(e) => {
                              setAccountPassword(e.target.value);
                              if (accountPasswordError) {
                                setAccountPasswordError(null);
                              }
                            }}
                            error={Boolean(accountPasswordError)}
                            aria-describedby={accountPasswordError ? 'checkout-create-password-error' : undefined}
                          />
                        </FieldWrapper>
                      )}
                    </div>
                  )}

                  <div className="flex scroll-mb-28 justify-end pt-2">
                    <Button
                      type="button"
                      onClick={() => void handleStepComplete(1)}
                    >
                      {t('common.next')}
                    </Button>
                  </div>
                </div>
              </CollapseRegion>
            </div>

            {/* Step 2: Shipping */}
            <div className="overflow-hidden rounded-card border border-border-default bg-surface">
              <button
                ref={step2HeaderRef}
                type="button"
                onClick={() => setActiveStep(2)}
                className="flex w-full items-center justify-between gap-4 bg-surface p-5 text-left font-heading text-h4 font-bold text-ink transition-colors duration-(--motion-button) hover:bg-surface-muted/50 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 focus-visible:ring-inset"
                aria-expanded={activeStep === 2}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={cn(
                      'flex size-8 shrink-0 items-center justify-center rounded-small text-caption font-bold tabular-nums transition-colors duration-(--motion-button) motion-reduce:transition-none',
                      completedSteps.includes(2)
                        ? 'bg-surface-select text-ink'
                        : activeStep === 2
                          ? 'bg-lime-400 text-graphite-900'
                          : 'bg-surface-muted text-ink-muted',
                    )}
                  >
                    {completedSteps.includes(2) ? <Check className="size-4" aria-hidden="true" /> : '2'}
                  </span>
                  <div className="min-w-0">
                    <span className="block">{t('checkout.steps.shipping')}</span>
                    {activeStep !== 2 && completedSteps.includes(2) && (
                      <span className="block truncate font-sans text-caption font-normal text-ink-muted">
                        {selectedMethod === 'pickup'
                          ? t('checkout.delivery.pickup')
                          : [
                              regionObj
                                ? getLocalized(regionObj.name, lang)
                                : selectedRegionId,
                              watchedValues.shipping?.city,
                              watchedValues.shipping?.street ||
                                watchedValues.shipping?.address,
                            ]
                              .filter(Boolean)
                              .join(', ')}
                      </span>
                    )}
                  </div>
                </div>
                {activeStep !== 2 &&
                  (completedSteps.includes(2) ? (
                    <span className="shrink-0 font-sans text-small font-semibold text-lime-700 underline underline-offset-4">
                      {t('account.addresses.edit')}
                    </span>
                  ) : (
                    <ChevronDown className="size-5 shrink-0 text-ink-muted" aria-hidden="true" />
                  ))}
              </button>

              <CollapseRegion open={activeStep === 2} keepMounted>
                <div className="space-y-4 border-t border-border-subtle p-4 sm:p-6">
                  <fieldset className="min-w-0 space-y-3">
                    <legend className="mb-3 font-heading text-h4 text-ink">{t('checkout.fields.method')}</legend>
                    <div className="grid grid-cols-1 gap-3">
                      {SHIPPING_METHODS.map((m) => {
                        const estimate = methodEstimates.get(m.id);
                        const unavailable = !visibleShippingMethods.some((method) => method.id === m.id) || estimate?.available === false;
                        const { cost } = calculateShippingCost({ method: m.id, regionId: selectedRegionId, subtotal, settings });
                        const MethodIcon = m.id === 'pickup' ? Store : Truck;
                        return (
                          <label
                            key={m.id}
                            className={cn(
                              'flex items-start gap-3 rounded-control border p-4 transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) motion-reduce:transition-none focus-within:ring-2 focus-within:ring-lime-700',
                              unavailable ? 'cursor-not-allowed border-border-subtle bg-surface-muted text-ink-muted' : 'cursor-pointer active:scale-[0.99] motion-reduce:transform-none',
                              selectedMethod === m.id
                                ? 'border-lime-400 bg-surface-select ring-1 ring-lime-500'
                                : 'border-border-subtle bg-surface hover:border-border-strong',
                            )}
                          >
                            <input
                              type="radio"
                              value={m.id}
                              disabled={unavailable || submitting}
                              aria-invalid={Boolean(errors.shipping?.method)}
                              aria-describedby={errors.shipping?.method ? 'checkout-method-error' : undefined}
                              {...register('shipping.method')}
                              className="mt-1 size-4 shrink-0 accent-lime-700"
                            />
                            <div className="min-w-0 flex-1 space-y-2">
                              <span className="flex items-start gap-2 text-small font-semibold text-ink">
                                <MethodIcon className="size-5 shrink-0 text-lime-700" strokeWidth={1.75} aria-hidden="true" />
                                {getLocalized(m.label, lang)}
                              </span>
                              <p className="text-caption text-ink-muted">{unavailable ? t('purchase.unavailable') : estimate?.label}</p>
                              {!unavailable && (
                                <p className="text-small font-semibold text-ink">
                                  {cost === 0 ? t('checkout.summary.free') : <Money amount={cost} />}
                                </p>
                              )}
                            </div>
                          </label>
                        );
                      })}
                    </div>
                    {errors.shipping?.method && <p id="checkout-method-error" role="alert" className="text-small text-status-danger">{t(errors.shipping.method.message || 'validation.required')}</p>}
                  </fieldset>

                  <h3 className="border-t border-border-subtle pt-4 font-heading text-h4 text-ink">{t('purchase.deliveryAddress')}</h3>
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
                            setValue('shipping.street', chosen.street || '', {
                              shouldValidate: false,
                            });
                            setValue('shipping.building', chosen.building || '', {
                              shouldValidate: false,
                            });
                            setValue('shipping.apartment', chosen.apartment || '', {
                              shouldValidate: false,
                            });
                            setValue('shipping.address', chosen.address, {
                              shouldValidate: true,
                            });
                          }
                        }}
                        className="flex h-11 w-full rounded-control border border-border-strong bg-surface px-3 py-2 text-base text-ink shadow-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-600 focus-visible:ring-offset-2 md:text-small"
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

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <FieldWrapper
                      label={t('checkout.fields.region')}
                      htmlFor="checkout-region"
                      error={errors.shipping?.region ? t(errors.shipping.region.message || 'validation.required') : undefined}
                    >
                      <select
                        id="checkout-region"
                        autoComplete="address-level1"
                        aria-invalid={Boolean(errors.shipping?.region)}
                        aria-describedby={errors.shipping?.region ? 'checkout-region-error' : undefined}
                        {...register('shipping.region')}
                        className="flex h-11 w-full rounded-control border border-border-strong bg-surface px-3 py-2 text-base text-ink shadow-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-600 focus-visible:ring-offset-2 md:text-small"
                      >
                        {regions.map((reg) => (
                          <option key={reg.id} value={reg.id}>
                            {getLocalized(reg.name, lang)}
                          </option>
                        ))}
                      </select>
                    </FieldWrapper>

                    <FieldWrapper
                      label={t('checkout.fields.city')}
                      htmlFor="checkout-city"
                      error={errors.shipping?.city ? t(errors.shipping.city.message || 'validation.required') : undefined}
                    >
                      <Input
                        id="checkout-city"
                        autoComplete="address-level2"
                        error={Boolean(errors.shipping?.city)}
                        aria-describedby={errors.shipping?.city ? 'checkout-city-error' : undefined}
                        {...register('shipping.city')}
                        placeholder={t('checkout.fields.city')}
                      />
                    </FieldWrapper>
                  </div>

                  {isCourierMethod(selectedMethod) ? (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                        <FieldWrapper
                          label={t('checkoutExtra.streetLabel')}
                          htmlFor="checkout-street"
                          error={errors.shipping?.street ? t(errors.shipping.street.message || 'validation.required') : undefined}
                        >
                          <Input
                            id="checkout-street"
                            autoComplete="address-line1"
                            error={Boolean(errors.shipping?.street)}
                            aria-describedby={errors.shipping?.street ? 'checkout-street-error' : undefined}
                            {...register('shipping.street')}
                            placeholder={t('checkoutExtra.streetLabel')}
                          />
                        </FieldWrapper>
                        <FieldWrapper
                          label={t('checkoutExtra.buildingLabel')}
                          htmlFor="checkout-building"
                          error={errors.shipping?.building ? t(errors.shipping.building.message || 'validation.required') : undefined}
                        >
                          <Input
                            id="checkout-building"
                            autoComplete="address-line2"
                            error={Boolean(errors.shipping?.building)}
                            aria-describedby={errors.shipping?.building ? 'checkout-building-error' : undefined}
                            {...register('shipping.building')}
                            placeholder={t('checkoutExtra.buildingLabel')}
                          />
                        </FieldWrapper>
                        <FieldWrapper
                          label={t('checkoutExtra.apartmentLabel')}
                          htmlFor="checkout-apartment"
                          error={errors.shipping?.apartment ? t(errors.shipping.apartment.message || 'validation.required') : undefined}
                        >
                          <Input
                            id="checkout-apartment"
                            autoComplete="address-line3"
                            error={Boolean(errors.shipping?.apartment)}
                            aria-describedby={errors.shipping?.apartment ? 'checkout-apartment-error' : undefined}
                            {...register('shipping.apartment')}
                            placeholder={t('checkoutExtra.apartmentLabel')}
                          />
                        </FieldWrapper>
                      </div>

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
                          aria-describedby={errors.shipping?.address ? 'checkout-address-error' : undefined}
                          {...register('shipping.address')}
                          placeholder={t('checkout.fields.address')}
                        />
                      </FieldWrapper>

                      <FieldWrapper
                        label={t('checkoutExtra.deliveryNotesLabel')}
                        htmlFor="checkout-delivery-notes"
                        error={errors.shipping?.notes ? t(errors.shipping.notes.message || 'validation.required') : undefined}
                      >
                        <Input
                          id="checkout-delivery-notes"
                          error={Boolean(errors.shipping?.notes)}
                          aria-describedby={errors.shipping?.notes ? 'checkout-delivery-notes-error' : undefined}
                          {...register('shipping.notes')}
                          autoComplete="off"
                        />
                      </FieldWrapper>
                    </div>
                  ) : (
                    <div className="space-y-1 rounded-control border border-border-subtle bg-surface-muted p-4 text-small text-ink-muted">
                      <p className="font-semibold text-ink">
                        {t('checkout.delivery.pickup')}
                      </p>
                      <p>{t('checkout.delivery.pickupAddress')}</p>
                    </div>
                  )}

                  <FieldWrapper
                    label={t('checkout.fields.note')}
                    htmlFor="checkout-note"
                    error={errors.note ? t(errors.note.message || 'validation.required') : undefined}
                  >
                    <Input id="checkout-note" {...register('note')} error={Boolean(errors.note)} aria-describedby={errors.note ? 'checkout-note-error' : undefined} autoComplete="off" />
                  </FieldWrapper>

                  <div className="flex scroll-mb-28 justify-end pt-2">
                    <Button
                      type="button"
                      onClick={() => void handleStepComplete(2)}
                    >
                      {t('common.next')}
                    </Button>
                  </div>
                </div>
              </CollapseRegion>
            </div>

            {/* Step 3: Payment */}
            <div className="overflow-hidden rounded-card border border-border-default bg-surface">
              <button
                ref={step3HeaderRef}
                type="button"
                onClick={() => setActiveStep(3)}
                className="flex w-full items-center justify-between gap-4 bg-surface p-5 text-left font-heading text-h4 font-bold text-ink transition-colors duration-(--motion-button) hover:bg-surface-muted/50 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 focus-visible:ring-inset"
                aria-expanded={activeStep === 3}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={cn(
                      'flex size-8 shrink-0 items-center justify-center rounded-small text-caption font-bold tabular-nums transition-colors duration-(--motion-button) motion-reduce:transition-none',
                      completedSteps.includes(3)
                        ? 'bg-surface-select text-ink'
                        : activeStep === 3
                          ? 'bg-lime-400 text-graphite-900'
                          : 'bg-surface-muted text-ink-muted',
                    )}
                  >
                    {completedSteps.includes(3) ? <Check className="size-4" aria-hidden="true" /> : '3'}
                  </span>
                  <div className="min-w-0">
                    <span className="block">{t('checkout.steps.payment')}</span>
                    {activeStep !== 3 && completedSteps.includes(3) && (
                      <span className="block truncate font-sans text-caption font-normal text-ink-muted">
                        {PAYMENT_METHODS.find((p) => p.id === watchedValues.payment)
                          ? getLocalized(
                              PAYMENT_METHODS.find(
                                (p) => p.id === watchedValues.payment,
                              )!.label,
                              lang,
                            )
                          : watchedValues.payment}
                      </span>
                    )}
                  </div>
                </div>
                {activeStep !== 3 &&
                  (completedSteps.includes(3) ? (
                    <span className="shrink-0 font-sans text-small font-semibold text-lime-700 underline underline-offset-4">
                      {t('account.addresses.edit')}
                    </span>
                  ) : (
                    <ChevronDown className="size-5 shrink-0 text-ink-muted" aria-hidden="true" />
                  ))}
              </button>

              <CollapseRegion open={activeStep === 3} keepMounted>
                <div className="space-y-4 border-t border-border-subtle p-4 sm:p-6">
                  <div className="flex items-start gap-3 rounded-control border border-border-subtle bg-surface-muted p-4 text-small">
                    <Info className="mt-0.5 size-5 shrink-0 text-lime-700" aria-hidden="true" />
                    <div className="space-y-1">
                      <p className="font-semibold text-ink">{t('purchase.demoLabel')}</p>
                      <p className="text-ink-muted">{t('purchase.demoDescription')}</p>
                    </div>
                  </div>
                  <fieldset className="min-w-0 space-y-3">
                    <legend className="sr-only">{t('checkout.paymentMethodLabel')}</legend>
                    {PAYMENT_METHODS.map((p) => {
                      const unavailable = !visiblePaymentMethods.some((method) => method.id === p.id);
                      const PaymentIcon = p.id === 'cash_on_delivery' ? Banknote : p.id === 'bank_transfer' ? Landmark : CreditCard;
                      return (
                      <label
                        key={p.id}
                        className={cn(
                          'flex items-start gap-3 rounded-control border p-4 transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) motion-reduce:transition-none focus-within:ring-2 focus-within:ring-lime-700',
                          unavailable ? 'cursor-not-allowed bg-surface-muted text-ink-muted' : 'cursor-pointer active:scale-[0.99] motion-reduce:transform-none',
                          watchedValues.payment === p.id
                            ? 'border-lime-400 bg-surface-select ring-1 ring-lime-500'
                            : 'border-border-subtle bg-surface hover:border-border-strong',
                        )}
                      >
                        <input
                          type="radio"
                          value={p.id}
                          disabled={unavailable || submitting}
                          aria-invalid={Boolean(errors.payment)}
                          aria-describedby={errors.payment ? 'checkout-payment-error' : undefined}
                          {...register('payment')}
                          className="mt-1 size-4 shrink-0 accent-lime-700"
                        />
                        <div className="min-w-0 space-y-2">
                          <span className="flex items-start gap-2 text-small font-semibold text-ink">
                            <PaymentIcon className="size-5 shrink-0 text-lime-700" strokeWidth={1.75} aria-hidden="true" />
                            {getLocalized(p.label, lang)}
                          </span>
                          <p className="text-caption text-ink-muted">
                            {unavailable ? t('purchase.unavailable') : p.isOnline ? t('purchase.demoLabel') : getLocalized(p.description, lang)}
                          </p>
                          {p.id === 'bank_transfer' &&
                            watchedValues.payment === 'bank_transfer' && (
                              <p className="pt-2 text-small font-medium text-ink">
                                {t('checkout.payment.transferNote')}
                              </p>
                            )}
                        </div>
                      </label>
                      );
                    })}
                    {errors.payment && <p id="checkout-payment-error" role="alert" className="text-small text-status-danger">{t(errors.payment.message || 'validation.required')}</p>}
                  </fieldset>

                  <div className="flex justify-end pt-2">
                    <Button
                      type="button"
                      onClick={() => void handleStepComplete(3)}
                    >
                      {t('common.next')}
                    </Button>
                  </div>
                </div>
              </CollapseRegion>
            </div>

            <div className="space-y-3 border-t border-border-default py-6">
              <h2 className="font-heading text-h4 text-ink">{t('purchase.reviewTitle')}</h2>
              <p className="text-small text-ink-muted">{t('purchase.reviewHint')}</p>
              <Button
                ref={reviewSubmitRef}
                type="submit"
                size="lg"
                loading={submitting}
                disabled={
                  submitting ||
                  completedSteps.length < 3 ||
                  productsQuery.isFetching || productsQuery.isError ||
                  validItems.length === 0 ||
                  hasBlockingIssues ||
                  belowWholesaleMin
                }
                className="h-auto min-h-12 w-full whitespace-normal py-3 text-small font-semibold [&_svg]:size-6"
              >
                <span>
                  {t('checkout.submit')} (<Money amount={total} />)
                </span>
                <ArrowRight className="size-6 shrink-0" aria-hidden="true" />
              </Button>
            </div>
          </form>
        </div>

        {/* Right Summary Column (Desktop) */}
        <div className="hidden min-w-0 space-y-4 rounded-card border border-border-default border-t-2 border-t-lime-400 bg-surface-muted p-4 sm:p-6 lg:sticky lg:top-[calc(var(--lumex-header-offset,96px)+0.5rem)] lg:block">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-heading text-h4 font-bold text-ink">{t('purchase.summaryTitle')}</h2>
            <span className="text-caption text-ink-muted">{t('cart.itemsCount', { count: validItems.reduce((count, item) => count + item.qty, 0) })}</span>
          </div>
          {summaryBody}
        </div>
      </div>

      {/* Sticky mobile bottom Checkout CTA */}
      <AnimatePresence>
        {!keyboardOpen && (
          <motion.div
            key="checkout-sticky-bar"
            data-fixed-layer="purchase"
            style={{ bottom: 'var(--lumex-nav-clearance, 0px)' }}
            initial={prefersReduced ? false : { opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: 20 }}
            transition={{
              duration: prefersReduced ? 0 : MOTION_DURATION.standard,
              ease: LUMEX_EASE,
            }}
            className="safe-bottom-bar fixed inset-x-0 z-30 flex items-center justify-between gap-3 border-t border-border-subtle bg-surface px-4 pt-3 shadow-2 motion-reduce:transition-none lg:hidden [@media(max-height:460px)]:hidden"
          >
            <div className="shrink-0" aria-live="polite">
              <p className="text-caption text-ink-muted">
                {t('checkout.summary.total')}
              </p>
              <Money amount={total} className="text-price font-extrabold text-ink" />
            </div>
            {completedSteps.length < 3 ? (
              <Button
                type="button"
                size="md"
                onClick={() => void handleStepComplete(activeStep)}
                className="h-auto min-h-12 min-w-0 whitespace-normal py-3"
              >
                {t('common.next')}
              </Button>
            ) : (
              <Button
                type="button"
                size="md"
                loading={submitting}
                disabled={
                  submitting ||
                  productsQuery.isFetching || productsQuery.isError ||
                  validItems.length === 0 ||
                  hasBlockingIssues ||
                  belowWholesaleMin
                }
                onClick={() => void handleSubmit(onSubmit, onInvalid)()}
                className="h-auto min-h-12 min-w-0 whitespace-normal py-3"
              >
                {t('checkout.submit')}
              </Button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
