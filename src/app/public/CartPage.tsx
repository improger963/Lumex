import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Minus, Plus, Trash2, ArrowRight, Check, X } from 'lucide-react';
import { toast } from 'sonner';
import { useProductsByIds } from '../../hooks/useProducts';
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

  const coupon = useCheckoutStore((s) => s.coupon);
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
          setCouponError(
            res.reason === 'min_subtotal'
              ? t('cart.coupon.minSubtotal')
              : t('cart.coupon.invalid'),
          );
        } else if (res.discount !== coupon.discount) {
          setCoupon({ ...coupon, discount: res.discount });
        }
      })
      .catch(() => {
        // ignore transient errors during background revalidation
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

      <div className="space-y-1.5 border-b border-lumex-mist pb-5">
        <h1 className="font-serif text-3xl font-semibold text-lumex-graphite sm:text-h1">
          {t('cart.title')}
        </h1>
        <p className="text-body text-lumex-stone">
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
              variant="obsidian"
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
          <div className="lg:col-span-2 space-y-4">
            {productsQuery.isLoading && allProducts.length === 0
              ? items.map((item) => (
                  <div
                    key={item.productId}
                    className="h-28 animate-pulse rounded-lg border border-lumex-mist bg-lumex-sand/60"
                  />
                ))
              : items.map((item) => {
                  const product = productsById[item.productId];
                  if (!product || !product.active) {
                return (
                  <div
                    key={item.productId}
                    className="flex items-center justify-between gap-4 rounded-lg border border-lumex-error/30 bg-lumex-error/5 p-4"
                  >
                    <div>
                      <p className="font-medium text-lumex-graphite">
                        {t('cart.unavailable')}
                      </p>
                      <p className="text-caption font-mono text-lumex-stone">
                        ID: {item.productId}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => remove(item.productId)}
                      className="text-lumex-error hover:text-lumex-error"
                    >
                      <Trash2 className="size-4 mr-1.5" />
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
                  className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 rounded-lg border border-lumex-mist bg-white p-4 shadow-soft"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="size-20 shrink-0 overflow-hidden rounded-md bg-lumex-sand">
                      <LumexImage
                        src={product.images[0] || ''}
                        alt={name}
                        className="size-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 space-y-1">
                      {brand && (
                        <span className="text-caption font-mono uppercase tracking-wider text-lumex-stone">
                          {brand}
                        </span>
                      )}
                      <Link
                        to={`/product/${product.slug}`}
                        className="line-clamp-2 font-heading text-base font-semibold text-lumex-graphite hover:underline decoration-lumex-mint underline-offset-4"
                      >
                        {name}
                      </Link>
                      <Money amount={product.price} className="text-small text-lumex-stone" />
                    </div>
                  </div>

                  <div className="flex w-full sm:w-auto items-center justify-between sm:justify-end gap-6 pt-2 sm:pt-0 border-t sm:border-0 border-lumex-mist">
                    <div className="flex items-center gap-1 rounded-md border border-lumex-mist bg-lumex-sand p-0.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-11 sm:size-8 rounded"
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
                        className="size-11 sm:size-8 rounded"
                        disabled={item.qty >= maxStock}
                        onClick={() => setQty(item.productId, item.qty + 1)}
                        aria-label={t('product.increaseQty')}
                      >
                        <Plus className="size-3.5" />
                      </Button>
                    </div>

                    <div className="text-right min-w-[90px]">
                      <Money amount={lineTotal} className="font-heading text-base font-bold text-lumex-graphite" />
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="text-lumex-stone hover:text-lumex-error"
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

          <div className="rounded-xl border border-lumex-mist/90 bg-white p-6 lumex-specular space-y-6 lg:sticky lg:top-24">
            <h2 className="font-serif text-2xl font-semibold text-lumex-graphite">
              {t('checkout.summary.subtotal')}
            </h2>

            <div className="space-y-3 border-b border-lumex-mist pb-4">
              <form onSubmit={handleApplyCoupon} className="flex gap-2">
                <Input
                  value={couponInput}
                  onChange={(e) => {
                    setCouponInput(e.target.value);
                    if (couponError) setCouponError(null);
                  }}
                  placeholder={t('cart.coupon.placeholder')}
                  aria-label={t('cart.coupon.inputAriaLabel')}
                  className="h-9 uppercase"
                />
                <Button
                  type="submit"
                  size="sm"
                  variant="secondary"
                  disabled={validatingCoupon || !couponInput.trim()}
                  className="h-9 shrink-0"
                >
                  {t('cart.coupon.apply')}
                </Button>
              </form>

              {couponError && (
                <p className="text-caption text-lumex-error">{couponError}</p>
              )}

              {coupon && (
                <div className="flex items-center justify-between rounded-md border border-lumex-success/35 bg-lumex-success/15 px-3 py-2 text-small text-lumex-graphite">
                  <div className="flex items-center gap-1.5 font-medium">
                    <Check className="size-4 text-lumex-graphite" />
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
                    className="size-11 sm:size-7 text-lumex-graphite hover:bg-lumex-success/20"
                  >
                    <X className="size-3.5" />
                  </Button>
                </div>
              )}
            </div>

            <div className="space-y-3 text-small">
              <div className="flex items-center justify-between text-lumex-stone">
                <span>{t('cart.subtotal')}</span>
                <span className="font-mono font-medium text-lumex-graphite">
                  <Money amount={subtotal} />
                </span>
              </div>

              {coupon && (
                <div className="flex items-center justify-between text-lumex-graphite">
                  <span>{t('checkout.summary.discount')}</span>
                  <span className="font-mono font-medium">
                    - <Money amount={discount} />
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between text-lumex-stone">
                <span>{t('checkout.summary.shipping')}</span>
                <span className="text-caption italic">
                  {t('cart.shippingNote')}
                </span>
              </div>

              <div className="flex items-center justify-between border-t-2 border-lumex-mint/40 pt-3 font-heading text-lg font-bold text-lumex-graphite">
                <span>{t('checkout.summary.total')}</span>
                <span className="font-mono text-price-lg text-lumex-graphite">
                  <Money amount={total} />
                </span>
              </div>
            </div>

            <Button
              type="button"
              size="lg"
              variant="obsidian"
              disabled={validItems.length === 0}
              onClick={() => navigate('/checkout')}
              className="w-full font-semibold"
            >
              <span>{t('cart.checkout')}</span>
              <ArrowRight className="size-4 ml-2" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
