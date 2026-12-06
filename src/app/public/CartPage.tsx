import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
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
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { EmptyState } from '../../components/common/EmptyState';
import { LumexImage } from '../../components/common/LumexImage';
import { Money } from '../../components/common/Money';
import { QuantityStepper } from '../../components/common/QuantityStepper';
import { RecentlyViewedStrip } from '../../components/product/RecentlyViewedStrip';

export function CartPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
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

  const setCoupon = useCheckoutStore((s) => s.setCoupon);
  const clearCoupon = useCheckoutStore((s) => s.clearCoupon);

  const [couponInput, setCouponInput] = useState('');
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        setKeyboardOpen(true);
      }
    };
    const onFocusOut = () => setKeyboardOpen(false);
    window.addEventListener('focusin', onFocusIn);
    window.addEventListener('focusout', onFocusOut);
    return () => {
      window.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('focusout', onFocusOut);
    };
  }, []);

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

  const total = Math.max(0, subtotal - discount);
  const vatRate = settings?.vatRate ?? 20;
  const vatAmount = computeIncludedVat(total, vatRate);
  const freeShipping = computeFreeShippingProgress(
    subtotal,
    settings?.freeShippingThreshold ?? 50000,
  );

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = couponInput.trim();
    if (!code) return;
    setValidatingCoupon(true);
    setCouponError(null);
    try {
      const res = await api.validateCoupon(code, subtotal);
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
    <div className={cn('space-y-8', items.length > 0 && 'pb-36 md:pb-24 lg:pb-0')}>
      <Breadcrumbs
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: t('cart.title') },
        ]}
      />

      <div className="space-y-2 border-b border-border-subtle pb-5">
        <h1 className="font-heading text-h2 font-extrabold tracking-tight text-ink sm:text-h1">
          {t('cart.title')}
        </h1>
        <p className="text-body text-ink-muted">
          {t('cart.itemsCount', { count: items.length })}
        </p>
      </div>

      {items.length === 0 ? (
        <EmptyState
          title={t('cart.empty')}
          description={t('cart.emptySubtitle')}
          action={
            <Button
              nativeButton={false}
              size="lg"
              render={<Link to="/catalog" />}
              className="font-semibold"
            >
              <span>{t('home.hero.ctaCatalog')}</span>
              <ArrowRight className="size-4" />
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-3 lg:items-start">
          <div className="space-y-4 lg:col-span-2">
            {freeShipping.threshold > 0 && (
              <div className="space-y-3 rounded-card border border-border-subtle bg-surface p-5 shadow-1">
                <div className="flex items-center gap-2 text-small font-medium text-ink">
                  <Truck className="size-4 shrink-0 text-emerald-800" />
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
                    className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                    style={{ width: `${freeShipping.percent}%` }}
                  />
                </div>
              </div>
            )}

            {productsQuery.isLoading && allProducts.length === 0
              ? items.map((item) => (
                  <Skeleton
                    key={`${item.productId}::${item.variantId ?? ''}`}
                    className="h-28 rounded-card border border-border-subtle"
                  />
                ))
              : items.map((item) => {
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
                      <div
                        key={lineKey}
                        className="flex items-center justify-between gap-4 rounded-card border border-status-danger/30 bg-status-danger/5 p-4"
                      >
                        <div>
                          <p className="font-medium text-ink">
                            {t('cartExtra.issueUnavailable')}
                          </p>
                          <p className="font-mono text-caption text-ink-muted">
                            ID: {item.productId}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => remove(item.productId, item.variantId)}
                          className="text-status-danger hover:text-status-danger"
                        >
                          <Trash2 className="mr-2 size-4" />
                          <span>{t('cart.remove')}</span>
                        </Button>
                      </div>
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
                    <div
                      key={lineKey}
                      className="space-y-3 rounded-card border border-border-subtle bg-surface p-4 shadow-1"
                    >
                      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
                        <div className="flex min-w-0 items-center gap-4">
                          <div className="size-20 shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface p-1">
                            <LumexImage
                              src={product.images[0] || ''}
                              alt={name}
                              fit="contain"
                              sizes="80px"
                              className="size-full"
                            />
                          </div>
                          <div className="min-w-0 space-y-1">
                            {brand && (
                              <span className="text-overline uppercase text-ink-muted">
                                {brand}
                              </span>
                            )}
                            <Link
                              to={`/product/${product.slug}`}
                              className="line-clamp-2 font-heading text-h4 font-semibold text-ink underline-offset-4 hover:underline hover:decoration-emerald-600"
                            >
                              {name}
                            </Link>
                            {variant && (
                              <p className="text-caption text-ink-muted">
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
                                className="inline-flex items-center gap-2 text-caption text-ink-muted"
                              >
                                <Truck
                                  className="size-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                                {t('delivery.cart.lineEstimate', {
                                  label: lineDelivery.label,
                                })}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex w-full flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-3 sm:w-auto sm:flex-nowrap sm:justify-end sm:gap-5 sm:border-0 sm:pt-0">
                          <QuantityStepper
                            size="sm"
                            value={item.qty}
                            min={0}
                            max={maxStock}
                            disabled={availableStock <= 0 && !lineDelivery?.available}
                            onChange={(next) =>
                              setQty(item.productId, next, item.variantId)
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
                            className="size-10 rounded-full text-ink-muted hover:text-status-danger sm:size-9 [@media(pointer:coarse)]:size-11"
                            onClick={() => remove(item.productId, item.variantId)}
                            aria-label={t('cart.remove')}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      </div>

                      {rowIssues.map((issue) => (
                        <div
                          key={`${issue.type}-${issue.availableStock}-${issue.currentPrice ?? 0}`}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-status-warning/35 bg-status-warning/10 px-3 py-2 text-small text-ink"
                        >
                          <span className="flex items-center gap-2">
                            <AlertTriangle className="size-4 shrink-0 text-status-warning" />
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
                                remove(item.productId, item.variantId)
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
                    </div>
                  );
                })}
          </div>

          <div className="space-y-6 rounded-card border border-border-subtle bg-surface p-6 shadow-1 lg:sticky lg:top-28">
            <h2 className="font-heading text-h4 font-bold text-ink">
              {t('checkout.summary.subtotal')}
            </h2>

            <div className="space-y-3 border-b border-border-subtle pb-4">
              <form onSubmit={handleApplyCoupon} className="flex gap-2">
                <Input
                  value={couponInput}
                  onChange={(e) => {
                    setCouponInput(e.target.value);
                    if (couponError) setCouponError(null);
                  }}
                  placeholder={t('cart.coupon.placeholder')}
                  aria-label={t('cart.coupon.inputAriaLabel')}
                  aria-invalid={couponError ? true : undefined}
                  aria-describedby={couponError ? 'cart-coupon-error' : undefined}
                  className="h-10 uppercase"
                />
                <Button
                  type="submit"
                  size="sm"
                  variant="secondary"
                  loading={validatingCoupon}
                  disabled={validatingCoupon || !couponInput.trim()}
                  className="h-10 shrink-0"
                >
                  {t('cart.coupon.apply')}
                </Button>
              </form>

              {couponError && (
                <p id="cart-coupon-error" role="alert" className="text-caption text-status-danger">
                  {couponError}
                </p>
              )}

              {coupon && (
                <div className="flex items-center justify-between rounded-control border border-emerald-200 bg-emerald-50 px-4 py-2 text-small text-emerald-800">
                  <div className="flex items-center gap-2 font-medium">
                    <Check className="size-4 text-emerald-800" />
                    <span>
                      {coupon.code} (
                      {coupon.type === 'percent' ? (
                        `${coupon.value}%`
                      ) : (
                        <Money amount={coupon.value} />
                      )}
                      )
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={handleRemoveCoupon}
                    aria-label={t('cart.coupon.removeAriaLabel')}
                    className="size-10 rounded-control text-emerald-800 hover:bg-emerald-100 sm:size-8 [@media(pointer:coarse)]:size-11"
                  >
                    <X className="size-3.5" />
                  </Button>
                </div>
              )}
            </div>

            <div className="space-y-3 text-small">
              <div className="flex items-center justify-between text-ink-muted">
                <span>{t('cart.subtotal')}</span>
                <span className="font-semibold text-ink">
                  <Money amount={subtotal} />
                </span>
              </div>

              {coupon && (
                <div className="flex items-center justify-between text-emerald-800">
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
                  className="space-y-1.5 rounded-control border border-border-subtle bg-surface-muted px-4 py-3"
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

              <div className="flex items-baseline justify-between border-t border-border-subtle pt-4">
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

            <Button
              type="button"
              size="lg"
              disabled={validItems.length === 0 || hasBlockingIssues}
              onClick={() => navigate('/checkout')}
              className="w-full"
            >
              <span>{t('cart.checkout')}</span>
              <ArrowRight className="ml-2 size-4" />
            </Button>
          </div>
        </div>
      )}

      <RecentlyViewedStrip />

      {items.length > 0 && !keyboardOpen && (
        <div className="fixed inset-x-0 bottom-[calc(62px+env(safe-area-inset-bottom,0px))] z-30 flex items-center justify-between gap-3 border-t border-border-subtle bg-surface/95 px-4 py-3 shadow-2 backdrop-blur-md md:bottom-0 md:safe-bottom-bar lg:hidden [@media(max-height:460px)]:hidden">
          <div className="min-w-0 shrink-0">
            <p className="text-caption text-ink-muted">
              {t('checkout.summary.total')}
            </p>
            <Money amount={total} className="text-price font-extrabold text-ink" />
          </div>
          <Button
            type="button"
            size="md"
            disabled={validItems.length === 0 || hasBlockingIssues}
            onClick={() => navigate('/checkout')}
            className="shrink-0"
          >
            <span>{t('cart.checkoutShort')}</span>
            <ArrowRight className="ml-2 size-4" />
          </Button>
        </div>
      )}
    </div>
  );
}
