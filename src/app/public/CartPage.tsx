import { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Minus, Plus, Trash2, ArrowRight, Check, X } from 'lucide-react';
import { toast } from 'sonner';
import { useProductsByIds } from '../../hooks/useProducts';
import { useCartCouponSync } from '../../hooks/useCartCouponSync';
import { useBrands } from '../../hooks/useBrands';
import { useCartStore } from '../../store/cartStore';
import { useCheckoutStore } from '../../store/checkoutStore';
import { useUiStore } from '../../store/uiStore';
import { api } from '../../services/apiClient';
import { getLocalized } from '../../lib/utils';
import { usePageSeo } from '../../lib/seo';
import type { Locale, PublicProduct } from '../../services/types';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { EmptyState } from '../../components/common/EmptyState';
import { LumexImage } from '../../components/common/LumexImage';
import { Money } from '../../components/common/Money';

export function CartPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const lang = useUiStore((s) => s.lang) as Locale;

  usePageSeo({
    title: `${t('cart.title')} — LUMEX`,
    description: t('pages.homeSeoDesc'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  const items = useCartStore((s) => s.items);
  const remove = useCartStore((s) => s.remove);
  const setQty = useCartStore((s) => s.setQty);

  const setCoupon = useCheckoutStore((s) => s.setCoupon);
  const clearCoupon = useCheckoutStore((s) => s.clearCoupon);

  const [couponInput, setCouponInput] = useState('');
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);

  const cartProductIds = useMemo(
    () => items.map((i) => i.productId),
    [items],
  );
  const productsQuery = useProductsByIds(cartProductIds);
  const brandsQuery = useBrands();
  const allProducts = productsQuery.data ?? [];
  const brands = brandsQuery.data ?? [];
  const brandsById = Object.fromEntries(brands.map((b) => [b.id, b]));

  const productsById: Record<string, PublicProduct> = {};
  for (const p of allProducts) {
    productsById[p.id] = p;
  }

  const validItems = items.filter((i) => {
    const p = productsById[i.productId];
    return p && p.active;
  });

  const subtotal = validItems.reduce((sum, item) => {
    const p = productsById[item.productId];
    return p ? sum + p.price * item.qty : sum;
  }, 0);

  const handleCouponAutoRemoved = useCallback(
    (reason: 'invalid' | 'expired' | 'min_subtotal') => {
      setCouponError(
        reason === 'min_subtotal'
          ? t('cart.coupon.minSubtotal')
          : t('cart.coupon.invalid'),
      );
    },
    [t],
  );

  const { coupon, discount } = useCartCouponSync({
    subtotal,
    productsReady: productsQuery.isSuccess,
    onAutoRemoved: handleCouponAutoRemoved,
  });

  const total = Math.max(0, subtotal - discount);

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = couponInput.trim();
    if (!code) return;
    setValidatingCoupon(true);
    setCouponError(null);
    try {
      const res = await api.validateCoupon(code, subtotal);
      if (res.valid && res.discount !== undefined && res.type && res.value !== undefined) {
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
      } else {
        if (res.reason === 'min_subtotal') {
          setCouponError(t('cart.coupon.minSubtotal'));
        } else {
          setCouponError(t('cart.coupon.invalid'));
        }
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
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: t('cart.title') },
        ]}
      />

      <div className="space-y-1.5 border-b border-alabaster-200 pb-5">
        <h1 className="font-serif text-3xl font-medium text-ink sm:text-h1">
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
            {productsQuery.isLoading && allProducts.length === 0
              ? items.map((item) => (
                  <div
                    key={item.productId}
                    className="h-28 animate-pulse rounded-md border border-alabaster-200 bg-alabaster-100"
                  />
                ))
              : items.map((item) => {
                  const product = productsById[item.productId];
                  if (!product || !product.active) {
                    return (
                      <div
                        key={item.productId}
                        className="flex items-center justify-between gap-4 rounded-md border border-status-danger/30 bg-status-danger/5 p-4"
                      >
                        <div>
                          <p className="font-medium text-ink">
                            {t('cart.unavailable')}
                          </p>
                          <p className="font-mono text-caption text-ink-muted">
                            ID: {item.productId}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => remove(item.productId)}
                          className="text-status-danger hover:text-status-danger"
                        >
                          <Trash2 className="mr-1.5 size-4" />
                          <span>{t('cart.remove')}</span>
                        </Button>
                      </div>
                    );
                  }

                  const name = getLocalized(product.name, lang);
                  const brand = brandsById[product.brandId]?.name;
                  const maxStock = Math.max(1, product.stock);
                  const lineTotal = product.price * item.qty;

                  return (
                    <div
                      key={item.productId}
                      className="flex flex-col items-start justify-between gap-4 rounded-md border border-alabaster-200 bg-alabaster-50 p-4 shadow-1 sm:flex-row sm:items-center"
                    >
                      <div className="flex min-w-0 items-center gap-4">
                        <div className="size-20 shrink-0 overflow-hidden rounded-xs bg-alabaster-100">
                          <LumexImage
                            src={product.images[0] || ''}
                            alt={name}
                            className="size-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 space-y-1">
                          {brand && (
                            <span className="font-mono text-caption uppercase tracking-wider text-ink-muted">
                              {brand}
                            </span>
                          )}
                          <Link
                            to={`/product/${product.slug}`}
                            className="line-clamp-2 font-heading text-base font-semibold text-ink underline-offset-4 hover:underline hover:decoration-emerald-600"
                          >
                            {name}
                          </Link>
                          <Money amount={product.price} className="text-small text-ink-muted" />
                        </div>
                      </div>

                      <div className="flex w-full items-center justify-between gap-6 border-t border-alabaster-200 pt-2 sm:w-auto sm:justify-end sm:border-0 sm:pt-0">
                        <div className="flex items-center gap-1 rounded-xs border border-alabaster-200 bg-alabaster-100 p-0.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-11 rounded-xs sm:size-8"
                            onClick={() => setQty(item.productId, item.qty - 1)}
                            aria-label={t('product.decreaseQty')}
                          >
                            <Minus className="size-3.5" />
                          </Button>
                          <span className="w-8 text-center font-mono text-small font-semibold tabular-nums">
                            {item.qty}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-11 rounded-xs sm:size-8"
                            disabled={item.qty >= maxStock}
                            onClick={() => setQty(item.productId, item.qty + 1)}
                            aria-label={t('product.increaseQty')}
                          >
                            <Plus className="size-3.5" />
                          </Button>
                        </div>

                        <div className="min-w-[90px] text-right">
                          <Money amount={lineTotal} className="font-mono text-base font-semibold text-ink" />
                        </div>

                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="text-ink-muted hover:text-status-danger"
                          onClick={() => remove(item.productId)}
                          aria-label={t('cart.remove')}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
          </div>

          <div className="space-y-6 rounded-md border border-alabaster-200 bg-alabaster-100 p-6 shadow-1 lg:sticky lg:top-32">
            <h2 className="font-serif text-2xl font-medium text-ink">
              {t('checkout.summary.subtotal')}
            </h2>

            <div className="space-y-3 border-b border-alabaster-200 pb-4">
              <form onSubmit={handleApplyCoupon} className="flex gap-2">
                <Input
                  value={couponInput}
                  onChange={(e) => {
                    setCouponInput(e.target.value);
                    if (couponError) setCouponError(null);
                  }}
                  placeholder={t('cart.coupon.placeholder')}
                  aria-label={t('cart.coupon.inputAriaLabel')}
                  className="h-10 uppercase"
                />
                <Button
                  type="submit"
                  size="sm"
                  variant="secondary"
                  disabled={validatingCoupon || !couponInput.trim()}
                  className="h-10 shrink-0"
                >
                  {t('cart.coupon.apply')}
                </Button>
              </form>

              {couponError && (
                <p className="text-caption text-status-danger">{couponError}</p>
              )}

              {coupon && (
                <div className="flex items-center justify-between rounded-xs border border-emerald-500/35 bg-emerald-50 px-3 py-2 text-small text-ink">
                  <div className="flex items-center gap-1.5 font-medium">
                    <Check className="size-4 text-emerald-700" />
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
                    className="size-11 text-ink hover:bg-emerald-100 sm:size-7"
                  >
                    <X className="size-3.5" />
                  </Button>
                </div>
              )}
            </div>

            <div className="space-y-3 text-small">
              <div className="flex items-center justify-between text-ink-muted">
                <span>{t('cart.subtotal')}</span>
                <span className="font-mono font-medium text-ink">
                  <Money amount={subtotal} />
                </span>
              </div>

              {coupon && (
                <div className="flex items-center justify-between text-emerald-700">
                  <span>{t('checkout.summary.discount')}</span>
                  <span className="font-mono font-medium">
                    - <Money amount={discount} />
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between text-ink-muted">
                <span>{t('checkout.summary.shipping')}</span>
                <span className="text-caption italic">
                  {t('cart.shippingNote')}
                </span>
              </div>

              <div className="flex items-center justify-between border-t border-alabaster-300 pt-3 font-heading text-lg font-semibold text-ink">
                <span>{t('checkout.summary.total')}</span>
                <span className="font-mono text-price-lg text-ink">
                  <Money amount={total} />
                </span>
              </div>
            </div>

            <Button
              type="button"
              size="lg"
              disabled={validItems.length === 0}
              onClick={() => navigate('/checkout')}
              className="w-full"
            >
              <span>{t('cart.checkout')}</span>
              <ArrowRight className="ml-2 size-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
