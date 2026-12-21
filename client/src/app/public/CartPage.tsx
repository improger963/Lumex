import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ShoppingCart,
  TicketPercent,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { LUMEX_EASE, MOTION_DURATION, useLumexReducedMotion } from '../../lib/motion';
import { useCartValidation } from '../../hooks/useCommerce';
import { useProductsByIds } from '../../hooks/useProducts';
import {
  useDeliveryContext,
  useDeliveryLanguage,
  useDeliveryTranslate,
} from '../../hooks/useDelivery';
import { useCartCouponSync } from '../../hooks/useCartCouponSync';
import { useBrands } from '../../hooks/useBrands';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { useVirtualKeyboardOpen } from '../../hooks/useVirtualKeyboardOpen';
import { useCartStore } from '../../store/cartStore';
import { useCheckoutStore } from '../../store/checkoutStore';
import { useUiStore } from '../../store/uiStore';
import { api } from '../../services/apiClient';
import {
  computeFreeShippingProgress,
  computeIncludedVat,
} from '../../lib/pricing';
import {
  cartHasSplitShipments,
  deliveryEstimateSignature,
  estimateCartDelivery,
  estimateDelivery,
  formatDeliveryLabel,
  resolveMethodForRegion,
  resolveShippingMethodConfig,
} from '../../lib/delivery';
import { cn, formatAmd, getLocalized } from '../../lib/utils';
import { usePageSeo } from '../../lib/seo';
import type { Locale, PublicProduct } from '../../services/types';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Skeleton } from '../../components/ui/skeleton';
import { PromisedDates } from '../../components/delivery/PromisedDates';
import { CmsBannerSlot } from '../../components/common/CmsBannerSlot';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { EmptyState } from '../../components/common/EmptyState';
import { ErrorState } from '../../components/common/ErrorState';
import { LumexImage } from '../../components/common/LumexImage';
import { Money } from '../../components/common/Money';
import { CollapseRegion, PresenceFade } from '../../components/common/MotionPrimitives';
import { QuantityStepper } from '../../components/common/QuantityStepper';
import { RecentlyViewedStrip } from '../../components/product/RecentlyViewedStrip';

export function CartPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const prefersReduced = useLumexReducedMotion();
  const lang = useUiStore((s) => s.lang) as Locale;

  usePageSeo({
    title: t('cart.title'),
    description: t('pages.homeSeoDesc'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  const items = useCartStore((s) => s.items);
  const remove = useCartStore((s) => s.remove);
  const setQty = useCartStore((s) => s.setQty);
  const updateExpectedPrice = useCartStore((s) => s.updateExpectedPrice);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  const restorePageFocusIfLost = () => {
    if (typeof window === 'undefined') return;
    window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (!active || active === document.body || !active.isConnected) {
        headingRef.current?.focus({ preventScroll: true });
      }
    });
  };

  const handleRemoveLine = (productId: string, variantId?: string) => {
    remove(productId, variantId);
    restorePageFocusIfLost();
  };

  const handleSetQtyLine = (productId: string, qty: number, variantId?: string) => {
    setQty(productId, qty, variantId);
    if (qty <= 0) {
      restorePageFocusIfLost();
    }
  };

  const setCoupon = useCheckoutStore((s) => s.setCoupon);
  const clearCoupon = useCheckoutStore((s) => s.clearCoupon);

  const [couponInput, setCouponInput] = useState('');
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [couponOpen, setCouponOpen] = useState(false);
  const keyboardOpen = useVirtualKeyboardOpen();

  const cartProductIds = useMemo(
    () => items.map((i) => i.productId),
    [items],
  );
  const productsQuery = useProductsByIds(cartProductIds);
  const validationQuery = useCartValidation(items);
  const brandsQuery = useBrands();
  const { data: settings } = useStoreSettings();
  const { settings: deliveryStore, region, now } = useDeliveryContext();
  const deliveryTranslate = useDeliveryTranslate();
  const deliveryLang = useDeliveryLanguage();

  const allProducts = productsQuery.data ?? [];
  const brands = brandsQuery.data ?? [];
  const brandsById = Object.fromEntries(brands.map((b) => [b.id, b]));

  const productsById: Record<string, PublicProduct> = {};
  for (const p of allProducts) {
    productsById[p.id] = p;
  }

  const issues = validationQuery.data?.issues ?? [];
  const hasBlockingIssues = issues.some(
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
      resolveMethodForRegion(region),
      region,
      now,
      deliveryStore,
    ).available;
  });

  // Per-line estimates + the cart-level promise (the slowest line), computed
  // with the exact function order placement uses.
  const lineDeliveries = useMemo(() => {
    const method = resolveShippingMethodConfig(
      resolveMethodForRegion(region),
      deliveryStore,
    );
    const map = new Map<
      string,
      { label: string; available: boolean; signature: string }
    >();
    for (const item of items) {
      const p = productsById[item.productId];
      if (!p) continue;
      const estimate = estimateDelivery(
        p,
        item.qty,
        method,
        region,
        now,
        deliveryStore,
      );
      map.set(`${item.productId}::${item.variantId ?? ''}`, {
        label: formatDeliveryLabel(estimate, deliveryTranslate, deliveryLang),
        available: estimate.available,
        signature: deliveryEstimateSignature(estimate),
      });
    }
    return map;
  }, [items, productsById, region, now, deliveryStore, deliveryTranslate, deliveryLang]);

  const cartPromise = useMemo(() => {
    const lines = validItems
      .map((item) => {
        const p = productsById[item.productId];
        return p ? { product: p, quantity: item.qty } : null;
      })
      .filter((line): line is { product: PublicProduct; quantity: number } =>
        Boolean(line),
      );
    return estimateCartDelivery(
      lines,
      resolveShippingMethodConfig(resolveMethodForRegion(region), deliveryStore),
      region,
      now,
      deliveryStore,
    );
  }, [validItems, productsById, region, now, deliveryStore]);

  const cartPromiseLabel = cartPromise
    ? formatDeliveryLabel(cartPromise, deliveryTranslate, deliveryLang)
    : '';

  // Admin-controlled partial fulfilment: only claim split delivery when the
  // store allows it AND the lines really carry different promises.
  const hasSplitShipments = useMemo(
    () =>
      cartHasSplitShipments(
        settings?.delivery?.splitShipments,
        [...lineDeliveries.values()],
      ),
    [settings, lineDeliveries],
  );

  const subtotal = validItems.reduce((sum, item) => {
    const p = productsById[item.productId];
    if (!p) return sum;
    const variant = item.variantId
      ? p.variants?.find((v) => v.id === item.variantId)
      : undefined;
    const unitPrice = Math.max(10, p.price + (variant?.priceDelta ?? 0));
    return sum + unitPrice * item.qty;
  }, 0);

  const handleCouponAutoRemoved = useCallback(
    (
      reason:
        | 'invalid'
        | 'expired'
        | 'min_subtotal'
        | 'usage_limit'
        | 'per_user_limit'
        | 'not_started',
    ) => {
      if (reason === 'min_subtotal') {
        setCouponError(t('cart.coupon.minSubtotal'));
      } else if (reason === 'usage_limit') {
        setCouponError(t('checkoutExtra.couponLimitReached'));
      } else if (reason === 'per_user_limit') {
        setCouponError(t('checkoutExtra.couponPerUserReached'));
      } else if (reason === 'not_started') {
        setCouponError(t('cart.coupon.invalid'));
      } else {
        setCouponError(t('cart.coupon.invalid'));
      }
    },
    [t],
  );

  const { coupon, discount } = useCartCouponSync({
    subtotal,
    productsReady: productsQuery.isSuccess,
    onAutoRemoved: handleCouponAutoRemoved,
  });

  useEffect(() => {
    if (coupon || couponError) {
      setCouponOpen(true);
    }
  }, [coupon, couponError]);

  const total = Math.max(0, subtotal - discount);
  const vatRate = settings?.vatRate ?? 20;
  const vatAmount = computeIncludedVat(total, vatRate);
  const freeShipping = computeFreeShippingProgress(
    total,
    settings?.regions.find((zone) => zone.id === region && zone.enabled !== false)?.freeAbove ?? 0,
  );

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = couponInput.trim();
    if (!code || validatingCoupon) return;
    setValidatingCoupon(true);
    setCouponError(null);
    try {
      // Backend mode validates against the server quote engine, which derives
      // the eligible subtotal from the real cart lines.
      const res = await api.validateCoupon(code, subtotal, undefined, validItems.map((i) => ({
        productId: i.productId,
        variantId: i.variantId,
        qty: i.qty,
      })));
      if (
        res.valid &&
        res.discount !== undefined &&
        res.type &&
        res.value !== undefined
      ) {
        setCoupon({
          code: code.toUpperCase(),
          type: res.type,
          value: res.value,
          discount: res.discount,
          minSubtotal: res.minSubtotal,
          expiresAt: res.expiresAt,
        });
        setCouponInput('');
        toast.success(t('cart.coupon.success'));
      } else if (res.reason === 'min_subtotal') {
        setCouponError(t('cart.coupon.minSubtotal'));
      } else if (res.reason === 'usage_limit') {
        setCouponError(t('checkoutExtra.couponLimitReached'));
      } else if (res.reason === 'per_user_limit') {
        setCouponError(t('checkoutExtra.couponPerUserReached'));
      } else {
        setCouponError(t('cart.coupon.invalid'));
      }
    } catch {
      setCouponError(t('cart.coupon.invalid'));
    } finally {
      setValidatingCoupon(false);
    }
  };

  const handleRemoveCoupon = () => {
    clearCoupon();
    toast.info(t('cart.coupon.removed'));
  };

  return (
    <div className={cn('min-w-0 space-y-5 [&_button]:min-h-11', items.length > 0 && 'pb-28 lg:pb-0')}>
      <Breadcrumbs
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: t('cart.title') },
        ]}
      />

      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-border-subtle pb-4">
        <h1 ref={headingRef} tabIndex={-1} className="font-heading text-h1 font-bold text-ink outline-none">
          {t('cart.title')}
        </h1>
        <p className="text-small text-ink-muted" aria-live="polite">
          {t('cart.itemsCount', { count: items.reduce((count, item) => count + item.qty, 0) })}
        </p>
      </div>

      <CmsBannerSlot placement="cart" />
      {items.length === 0 ? (
        <EmptyState
          compact
          icon={<ShoppingCart className="size-12" strokeWidth={1.75} aria-hidden="true" />}
          title={t('cart.empty')}
          description={t('cart.emptySubtitle')}
          action={
            <Button
              nativeButton={false}
              size="lg"
              render={<Link to="/catalog" />}
              className="h-auto min-h-12 whitespace-normal py-3 font-semibold [&_svg]:size-6"
            >
              <span>{t('home.hero.ctaCatalog')}</span>
              <ArrowRight className="size-6" aria-hidden="true" />
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start xl:grid-cols-[minmax(0,1fr)_380px] xl:gap-8">
          <div className="min-w-0 space-y-4">
            {freeShipping.threshold > 0 && (
              <div className="space-y-3 border-b border-border-default py-5">
                <div className="flex items-center gap-2 text-small font-medium text-ink">
                  <Truck className="size-5 shrink-0 text-lime-700" aria-hidden="true" />
                  <span>
                    {freeShipping.qualified
                      ? t('cartExtra.freeShippingUnlocked')
                      : t('cartExtra.freeShippingProgress', {
                          amount: formatAmd(freeShipping.remaining),
                        })}
                  </span>
                </div>
                <div
                  className="h-2 w-full overflow-hidden rounded-full bg-surface-muted"
                  role="progressbar"
                  aria-label={t('checkout.summary.shipping')}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(freeShipping.percent)}
                  aria-valuetext={
                    freeShipping.qualified
                      ? t('cartExtra.freeShippingUnlocked')
                      : t('cartExtra.freeShippingProgress', {
                          amount: formatAmd(freeShipping.remaining),
                        })
                  }
                >
                  <div
                    className="h-full w-full origin-left rounded-full bg-lime-600 transition-transform duration-(--motion-standard) ease-out motion-reduce:transition-none"
                    style={{
                      transform: `scaleX(${Math.max(0, Math.min(100, freeShipping.percent)) / 100})`,
                    }}
                  />
                </div>
              </div>
            )}

            {productsQuery.isError ? <ErrorState onRetry={() => void productsQuery.refetch()} /> : productsQuery.isLoading && allProducts.length === 0
              ? items.map((item) => (
                  <Skeleton
                    key={`${item.productId}::${item.variantId ?? ''}`}
                    className="h-28 rounded-card border border-border-subtle"
                  />
                ))
              : (
                <AnimatePresence initial={false}>
                  {items.map((item) => {
                  const lineKey = `${item.productId}::${item.variantId ?? ''}`;
                  const product = productsById[item.productId];
                  const rowIssues = issues.filter(
                    (issue) =>
                      issue.productId === item.productId &&
                      (issue.variantId ?? undefined) ===
                        (item.variantId ?? undefined),
                  );

                  if (!product || !product.active) {
                    return (
                      <motion.div
                        key={lineKey}
                        initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
                        transition={{
                          duration: prefersReduced ? 0 : MOTION_DURATION.micro,
                          ease: LUMEX_EASE,
                        }}
                        className="flex items-center justify-between gap-4 rounded-card border border-status-danger/30 bg-status-danger/5 p-4"
                      >
                        <div>
                          <p className="font-medium text-ink">
                            {t('cartExtra.issueUnavailable')}
                          </p>
                          <p className="break-all font-mono text-caption text-ink-muted">
                            {item.productId}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRemoveLine(item.productId, item.variantId)}
                          className="h-auto min-h-11 shrink-0 whitespace-normal text-status-danger hover:text-status-danger [&_svg]:size-5"
                        >
                          <Trash2 className="size-5" aria-hidden="true" />
                          <span>{t('cart.remove')}</span>
                        </Button>
                      </motion.div>
                    );
                  }

                  const name = getLocalized(product.name, lang);
                  const brand = brandsById[product.brandId]?.name;
                  const variant = item.variantId
                    ? product.variants?.find((v) => v.id === item.variantId)
                    : undefined;
                  const unitPrice = Math.max(
                    10,
                    product.price + (variant?.priceDelta ?? 0),
                  );
                  const availableStock = variant?.stock ?? product.stock;
                  const lineDelivery = lineDeliveries.get(lineKey);
                  const maxStock =
                    availableStock > 0
                      ? Math.max(1, availableStock)
                      : lineDelivery?.available
                        ? 10
                        : 1;
                  const lineTotal = unitPrice * item.qty;

                  return (
                    <motion.div
                      key={lineKey}
                      initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
                      transition={{
                        duration: prefersReduced ? 0 : MOTION_DURATION.micro,
                        ease: LUMEX_EASE,
                      }}
                      className="space-y-3 border-b border-border-default py-5"
                    >
                      <div className="grid min-w-0 gap-3 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-center">
                        <div className="flex min-w-0 items-start gap-3 sm:gap-4">
                          <div className="size-20 shrink-0 overflow-hidden rounded-control bg-surface-muted p-1 sm:size-24">
                            <LumexImage
                              src={product.images[0] || ''}
                              alt={name}
                              fit="contain"
                              sizes="(min-width: 640px) 96px, 80px"
                              className="size-full bg-surface-muted"
                            />
                          </div>
                          <div className="min-w-0 space-y-1">
                            {brand && (
                              <span className="text-caption font-medium text-ink-muted">
                                {brand}
                              </span>
                            )}
                            <Link
                              to={`/product/${product.slug}`}
                              title={name}
                              className="line-clamp-2 font-heading text-product text-ink underline-offset-4 hover:underline hover:decoration-lime-500"
                            >
                              {name}
                            </Link>
                            {variant && (
                              <p className="break-words text-caption text-ink-muted">
                                {getLocalized(variant.label, lang)}
                              </p>
                            )}
                            {/* The line total is already loud on the right; repeating
                                the same number as a muted unit price reads as a duplicate
                                whenever qty is 1. Show the multiplier only when it matters. */}
                            {item.qty > 1 && (
                              <p className="flex items-baseline gap-1 text-small text-ink-muted">
                                <Money amount={unitPrice} />
                                <span className="tabular-nums">
                                  {t('cart.qtyTimes', { count: item.qty })}
                                </span>
                              </p>
                            )}
                            {lineDelivery?.label && (
                              <p
                                data-testid={`cart-line-delivery-${product.id}`}
                                className="inline-flex items-start gap-2 text-caption text-ink-muted"
                              >
                                <Truck
                                  className="mt-0.5 size-4 shrink-0"
                                  aria-hidden="true"
                                />
                                {t('delivery.cart.lineEstimate', {
                                  label: lineDelivery.label,
                                })}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3 xl:flex-nowrap xl:justify-end xl:gap-3 xl:border-0 xl:pt-0">
                          <QuantityStepper
                            size="sm"
                            className="h-12 gap-0 rounded-control p-0 sm:h-12 [&_button]:size-11 [&_button]:rounded-control [&_svg]:size-4"
                            value={item.qty}
                            min={0}
                            max={maxStock}
                            disabled={availableStock <= 0 && !lineDelivery?.available}
                            onChange={(next) =>
                              handleSetQtyLine(item.productId, next, item.variantId)
                            }
                            decreaseLabel={t('product.decreaseQty')}
                            increaseLabel={t('product.increaseQty')}
                            groupLabel={t('product.qty')}
                          />

                          <div className="min-w-0 text-right sm:min-w-[90px]">
                            <Money
                              amount={lineTotal}
                              className="text-h4 text-ink"
                            />
                          </div>

                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-11 rounded-control text-ink-muted hover:text-status-danger sm:size-11 [&_svg]:size-5"
                            onClick={() => handleRemoveLine(item.productId, item.variantId)}
                            aria-label={`${t('cart.remove')}: ${name}`}
                          >
                            <Trash2 className="size-5" aria-hidden="true" />
                          </Button>
                        </div>
                      </div>

                      {rowIssues.map((issue) => (
                        <div
                          key={`${issue.type}-${issue.availableStock}-${issue.currentPrice ?? 0}`}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-status-warning/35 bg-status-warning/10 px-3 py-2 text-small text-ink"
                        >
                          <span className="flex items-center gap-2">
                            <AlertTriangle className="size-4 shrink-0 text-lumex-warning-text" aria-hidden="true" />
                            {issue.type === 'out_of_stock' &&
                              t('cartExtra.issueOutOfStock')}
                            {issue.type === 'qty_reduced' &&
                              t('cartExtra.issueQtyReduced', {
                                available: issue.availableStock,
                              })}
                            {issue.type === 'price_changed' &&
                              t('cartExtra.issuePriceChanged', {
                                oldPrice: formatAmd(issue.previousPrice ?? 0),
                                newPrice: formatAmd(issue.currentPrice ?? unitPrice),
                              })}
                          </span>
                          {issue.type === 'out_of_stock' && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              onClick={() =>
                                handleRemoveLine(item.productId, item.variantId)
                              }
                              className="text-status-danger"
                            >
                              {t('cart.remove')}
                            </Button>
                          )}
                          {issue.type === 'qty_reduced' &&
                            issue.availableStock > 0 && (
                              <Button
                                type="button"
                                variant="secondary"
                                size="xs"
                                onClick={() =>
                                  setQty(
                                    item.productId,
                                    issue.availableStock,
                                    item.variantId,
                                  )
                                }
                              >
                                {t('common.apply')} ({issue.availableStock})
                              </Button>
                            )}
                          {issue.type === 'price_changed' &&
                            issue.currentPrice !== undefined && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                onClick={() =>
                                  updateExpectedPrice(
                                    item.productId,
                                    item.variantId,
                                    issue.currentPrice!,
                                  )
                                }
                              >
                                {t('cartExtra.dismissNotice')}
                              </Button>
                            )}
                        </div>
                      ))}
                    </motion.div>
                  );
                })}
                </AnimatePresence>
              )}
          </div>

          <div className="min-w-0 space-y-5 rounded-card border border-border-default border-t-2 border-t-lime-400 bg-surface-muted p-4 sm:p-6 lg:sticky lg:top-[calc(var(--lumex-header-offset,96px)+0.5rem)]">
            <h2 className="font-heading text-h4 font-bold text-ink">
              {t('purchase.summaryTitle')}
            </h2>
            <p className="text-caption text-ink-muted">{t('cart.itemsCount', { count: items.reduce((count, item) => count + item.qty, 0) })}</p>

            <div className="border-b border-border-subtle pb-3">
              <button
                type="button"
                aria-expanded={couponOpen}
                aria-controls="cart-coupon-panel"
                onClick={() => setCouponOpen((v) => !v)}
                className="flex min-h-11 w-full items-center gap-2 text-left text-small font-semibold text-ink transition-colors duration-(--motion-button) hover:text-ink motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
              >
                <TicketPercent className="size-5 text-lime-700" aria-hidden="true" />
                <span>{t('cart.coupon.inputAriaLabel')}</span>
                <ChevronDown
                  className={cn(
                    'ml-auto size-5 shrink-0 transition-transform duration-(--motion-standard) ease-out motion-reduce:transition-none',
                    couponOpen && 'rotate-180',
                  )}
                  aria-hidden="true"
                />
              </button>
              <CollapseRegion open={couponOpen} id="cart-coupon-panel" keepMounted>
                <div>
                  <label htmlFor="cart-coupon" className="mb-2 mt-3 block text-caption font-medium text-ink-muted">{t('cart.coupon.placeholder')}</label>
                  <form onSubmit={handleApplyCoupon} className="flex flex-wrap gap-2">
                    <Input
                      id="cart-coupon"
                      value={couponInput}
                      onChange={(e) => {
                        setCouponInput(e.target.value);
                        if (couponError) setCouponError(null);
                      }}
                      placeholder={t('cart.coupon.placeholder')}
                      aria-invalid={couponError ? true : undefined}
                      aria-describedby={couponError ? 'cart-coupon-error' : undefined}
                      autoComplete="off"
                      spellCheck={false}
                      className="h-12 min-w-0 flex-1 uppercase text-base md:text-base"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      variant="secondary"
                      loading={validatingCoupon}
                      disabled={validatingCoupon || !couponInput.trim()}
                      className="h-12 shrink-0"
                    >
                      {t('cart.coupon.apply')}
                    </Button>
                  </form>

                  <PresenceFade show={Boolean(couponError)} itemKey="cart-coupon-err">
                    <p id="cart-coupon-error" role="alert" className="mt-2 text-caption text-status-danger">
                      {couponError}
                    </p>
                  </PresenceFade>

                  <PresenceFade show={Boolean(coupon)} itemKey={coupon?.code ?? 'coupon-applied'}>
                    {coupon && (
                      <div role="status" className="mt-3 flex items-center justify-between gap-2 rounded-control border border-lime-200 bg-lime-50 px-3 py-2 text-small text-lime-700">
                        <div className="flex min-w-0 items-start gap-2 font-medium">
                          <Check className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                          <span className="min-w-0 break-words">
                            {coupon.code}
                            <span className="block text-caption">{t('checkout.summary.discount')}: −<Money amount={discount} /></span>
                          </span>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={handleRemoveCoupon}
                          aria-label={t('cart.coupon.removeAriaLabel')}
                          className="size-11 shrink-0 rounded-control text-lime-700 hover:bg-lime-100 sm:size-11 [&_svg]:size-5"
                        >
                          <X className="size-5" aria-hidden="true" />
                        </Button>
                      </div>
                    )}
                  </PresenceFade>
                </div>
              </CollapseRegion>
            </div>

            <div className="space-y-3 text-small">
              <div className="flex items-center justify-between text-ink-muted">
                <span>{t('cart.subtotal')}</span>
                <span className="font-semibold text-ink">
                  <Money amount={subtotal} />
                </span>
              </div>

              {coupon && (
                <div className="flex items-center justify-between text-lime-700">
                  <span>{t('checkout.summary.discount')}</span>
                  <span className="font-semibold">
                    - <Money amount={discount} />
                  </span>
                </div>
              )}

              <div className="flex items-start justify-between gap-4 text-ink-muted">
                <span className="shrink-0">{t('checkout.summary.shipping')}</span>
                <span className="text-right text-caption">
                  {t('cart.shippingNote')}
                </span>
              </div>

              {cartPromiseLabel && (
                <div
                  data-testid="cart-delivery-estimate"
                  className="space-y-1.5 border-y border-border-default py-3"
                >
                  <span className="flex items-center gap-2 text-caption font-medium text-ink-muted">
                    <Truck className="size-4 shrink-0" aria-hidden="true" />
                    {t('delivery.cart.overallEstimate')}
                  </span>
                  <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-small">
                    <span className="font-semibold text-ink">{cartPromiseLabel}</span>
                    <PromisedDates
                      minDate={cartPromise?.minDate}
                      maxDate={cartPromise?.maxDate}
                    />
                  </span>
                  {hasSplitShipments && (
                    <span
                      data-testid="cart-split-shipments"
                      className="block text-caption text-ink-muted"
                    >
                      {t('delivery.product.splitShipmentsNote')}
                    </span>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border-subtle pt-4">
                <span className="text-small font-semibold text-ink-muted">{t('checkout.summary.total')}</span>
                <span className="text-price-lg font-bold text-ink" aria-live="polite">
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

            <Button
              type="button"
              size="lg"
              disabled={productsQuery.isFetching || productsQuery.isError || validItems.length === 0 || hasBlockingIssues}
              onClick={() => navigate('/checkout')}
              className="h-auto min-h-12 w-full whitespace-normal py-3 [&_svg]:size-6"
            >
              <span>{t('cart.checkout')}</span>
              <ArrowRight className="size-6" aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}

      <RecentlyViewedStrip embedded />

      <AnimatePresence>
        {items.length > 0 && !keyboardOpen && (
          <motion.div
            key="cart-sticky-bar"
            data-fixed-layer="purchase"
            style={{ bottom: 'var(--lumex-nav-clearance, 0px)' }}
            initial={prefersReduced ? false : { opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: 20 }}
            transition={{
              duration: prefersReduced ? 0 : MOTION_DURATION.standard,
              ease: LUMEX_EASE,
            }}
            className="fixed inset-x-0 z-30 flex items-center justify-between gap-3 border-t border-border-subtle bg-surface px-4 py-3 shadow-2 motion-reduce:transition-none md:safe-bottom-bar lg:hidden [@media(max-height:460px)]:hidden"
          >
            <div className="min-w-0 shrink-0">
              <p className="text-caption text-ink-muted">
                {t('checkout.summary.total')}
              </p>
              <Money amount={total} className="text-price font-extrabold text-ink" />
            </div>
            <Button
              type="button"
              size="md"
              disabled={productsQuery.isFetching || productsQuery.isError || validItems.length === 0 || hasBlockingIssues}
              onClick={() => navigate('/checkout')}
              className="h-auto min-h-12 min-w-0 whitespace-normal px-3 py-2 [&_svg]:size-6"
            >
              <span>{t('cart.checkoutShort')}</span>
              <ArrowRight className="size-6" aria-hidden="true" />
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
