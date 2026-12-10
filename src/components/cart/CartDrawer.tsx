import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowRight, ShoppingCart, Trash2, Truck, X } from 'lucide-react';
import { LUMEX_EASE, MOTION_DURATION, useLumexReducedMotion } from '../../lib/motion';
import { useCartValidation } from '../../hooks/useCommerce';
import { useProductsByIds } from '../../hooks/useProducts';
import { useCartCouponSync } from '../../hooks/useCartCouponSync';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { useWholesaleTier } from '../../hooks/useCustomerPricingGroup';
import { useCartStore, type CartItem } from '../../store/cartStore';
import { useUiStore } from '../../store/uiStore';
import {
  computeFreeShippingProgress,
  computeIncludedVat,
  resolveCatalogPricing,
} from '../../lib/pricing';
import type { WholesaleTierInput } from '../../lib/pricing';
import { formatAmd, getLocalized } from '../../lib/utils';
import type {
  CartValidationLineIssue,
  Locale,
  PublicProduct,
} from '../../services/types';
import { Button } from '../ui/button';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '../ui/sheet';
import { Skeleton } from '../ui/skeleton';
import { EmptyState } from '../common/EmptyState';
import { ErrorState } from '../common/ErrorState';
import { LumexImage } from '../common/LumexImage';
import { Money } from '../common/Money';
import { QuantityStepper } from '../common/QuantityStepper';

type CartRowProps = {
  item: CartItem;
  product?: PublicProduct;
  issues: CartValidationLineIssue[];
  tier?: WholesaleTierInput;
  lang: Locale;
  onSetQty: (productId: string, qty: number, variantId?: string) => void;
  onRemove: (productId: string, variantId?: string) => void;
  onDismissPriceChange: (
    productId: string,
    variantId: string | undefined,
    price: number,
  ) => void;
};

const CartRow = memo(function CartRow({
  item,
  product,
  issues,
  tier,
  lang,
  onSetQty,
  onRemove,
  onDismissPriceChange,
}: CartRowProps) {
  const { t } = useTranslation();
  const prefersReduced = useLumexReducedMotion();
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const setCartOpen = useUiStore((s) => s.setCartOpen);

  if (!product || !product.active) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-card border border-status-danger/30 bg-status-danger/5 p-4 text-small">
        <div className="space-y-1">
          <p className="font-medium text-ink">{t('cartExtra.issueUnavailable')}</p>
          <p className="break-all font-mono text-caption text-ink-muted">{item.productId}</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => onRemove(item.productId, item.variantId)}
          className="size-11 shrink-0 p-0 text-status-danger hover:bg-status-danger/10 hover:text-status-danger [&_svg]:size-5"
        >
          <Trash2 className="size-4" aria-hidden="true" />
          <span className="sr-only">{t('cart.remove')}</span>
        </Button>
      </div>
    );
  }

  const name = getLocalized(product.name, lang);
  const variant = item.variantId
    ? product.variants?.find((v) => v.id === item.variantId)
    : undefined;
  const unitPrice = Math.max(
    10,
    resolveCatalogPricing(product, Date.now(), tier ? { ...tier, qty: item.qty } : undefined).price + (variant?.priceDelta ?? 0),
  );
  const availableStock = variant?.stock ?? product.stock;
  const maxStock = Math.max(1, availableStock);
  const lineTotal = unitPrice * item.qty;

  return (
    <div className="space-y-3 border-b border-border-subtle pb-4 last:border-0">
      <div className="flex items-start gap-3">
        <div className="size-20 shrink-0 overflow-hidden rounded-control bg-surface-warm p-1">
          <LumexImage
            src={product.images[0] || ''}
            alt={name}
            fit="contain"
            sizes="80px"
            className="size-full bg-surface-warm"
          />
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <Link
            to={`/product/${product.slug}`}
            onClick={() => setCartOpen(false)}
            title={name}
            className="line-clamp-2 font-heading text-product text-ink underline-offset-4 hover:underline hover:decoration-brand-800"
          >
            {name}
          </Link>
          {variant && (
            <p className="break-words text-caption text-ink-muted">
              {getLocalized(variant.label, lang)}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Money amount={unitPrice} className="text-small font-medium text-ink-muted" />
            <QuantityStepper
              size="sm"
              className="h-12 gap-0 rounded-control p-0 sm:h-12 [&_button]:size-11 [&_button]:rounded-control [&_svg]:size-4"
              value={item.qty}
              min={0}
              max={maxStock}
              disabled={availableStock <= 0}
              onChange={(next) => onSetQty(item.productId, next, item.variantId)}
              decreaseLabel={t('product.decreaseQty')}
              increaseLabel={t('product.increaseQty')}
              groupLabel={t('product.qty')}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-price font-bold text-ink">
              <Money amount={lineTotal} />
            </span>

            <AnimatePresence mode="wait" initial={false}>
              {confirmingRemove ? (
                <motion.div
                  key="confirm"
                  initial={prefersReduced ? false : { opacity: 0, x: 6 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={prefersReduced ? undefined : { opacity: 0, x: 6 }}
                  transition={{
                    duration: prefersReduced ? 0 : MOTION_DURATION.instant,
                    ease: LUMEX_EASE,
                  }}
                  className="flex flex-wrap items-center gap-1"
                >
                  <span className="min-w-0 break-words text-caption font-medium text-status-danger">
                    {t('cart.removeConfirm')}
                  </span>
                  <Button
                    type="button"
                    variant="destructive"
                    size="xs"
                    onClick={() => onRemove(item.productId, item.variantId)}
                  >
                    {t('common.apply')}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setConfirmingRemove(false)}
                  >
                    {t('common.cancel')}
                  </Button>
                </motion.div>
              ) : (
                <motion.div
                  key="trigger"
                  initial={prefersReduced ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={prefersReduced ? undefined : { opacity: 0 }}
                  transition={{
                    duration: prefersReduced ? 0 : MOTION_DURATION.instant,
                    ease: LUMEX_EASE,
                  }}
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-label={`${t('cart.remove')}: ${name}`}
                    className="size-11 rounded-control p-0 text-ink-muted hover:text-status-danger [&_svg]:size-5"
                    onClick={() => setConfirmingRemove(true)}
                  >
                    <Trash2 className="size-5" aria-hidden="true" />
                  </Button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {issues.map((issue) => (
        <div
          key={`${issue.type}-${issue.availableStock}-${issue.currentPrice ?? 0}`}
          className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-status-warning/35 bg-status-warning/10 px-3 py-2 text-caption text-ink"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="size-4 shrink-0 text-lumex-warning-text" aria-hidden="true" />
            {issue.type === 'out_of_stock' && t('cartExtra.issueOutOfStock')}
            {issue.type === 'qty_reduced' &&
              t('cartExtra.issueQtyReduced', { available: issue.availableStock })}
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
              onClick={() => onRemove(item.productId, item.variantId)}
              className="min-h-11 px-2 text-status-danger"
            >
              {t('cart.remove')}
            </Button>
          )}
          {issue.type === 'qty_reduced' && issue.availableStock > 0 && (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={() =>
                onSetQty(item.productId, issue.availableStock, item.variantId)
              }
              className="min-h-11 px-2"
            >
              {t('common.apply')} ({issue.availableStock})
            </Button>
          )}
          {issue.type === 'price_changed' && issue.currentPrice !== undefined && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() =>
                onDismissPriceChange(
                  item.productId,
                  item.variantId,
                  issue.currentPrice!,
                )
              }
              className="min-h-11 px-2"
            >
              {t('cartExtra.dismissNotice')}
            </Button>
          )}
        </div>
      ))}
    </div>
  );
});

export function CartDrawer() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const prefersReduced = useLumexReducedMotion();
  const lang = useUiStore((s) => s.lang) as Locale;
  const cartOpen = useUiStore((s) => s.cartOpen);
  const setCartOpen = useUiStore((s) => s.setCartOpen);
  const mountedRef = useRef(false);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const emptyCtaRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    mountedRef.current = true;
  }, []);

  const items = useCartStore((s) => s.items);
  const remove = useCartStore((s) => s.remove);
  const setQty = useCartStore((s) => s.setQty);
  const updateExpectedPrice = useCartStore((s) => s.updateExpectedPrice);

  const restoreDrawerFocusIfLost = () => {
    if (typeof window === 'undefined') return;
    window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (!active || active === document.body || !active.isConnected) {
        (emptyCtaRef.current ?? closeBtnRef.current)?.focus({ preventScroll: true });
      }
    });
  };

  const handleRemoveItem = (productId: string, variantId?: string) => {
    remove(productId, variantId);
    restoreDrawerFocusIfLost();
  };

  const handleSetQtyItem = (productId: string, qty: number, variantId?: string) => {
    setQty(productId, qty, variantId);
    if (qty <= 0) {
      restoreDrawerFocusIfLost();
    }
  };

  const cartProductIds = useMemo(
    () => items.map((i) => i.productId),
    [items],
  );
  const productsQuery = useProductsByIds(cartProductIds);
  const validationQuery = useCartValidation(items, cartOpen);
  const { data: settings } = useStoreSettings();
  const wholesaleTier = useWholesaleTier();

  const allProducts = productsQuery.data ?? [];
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
    const stock = variant?.stock ?? p.stock;
    return stock > 0;
  });

  const subtotal = validItems.reduce((sum, item) => {
    const p = productsById[item.productId];
    if (!p) return sum;
    const variant = item.variantId
      ? p.variants?.find((v) => v.id === item.variantId)
      : undefined;
    const unitPrice = Math.max(
      10,
      resolveCatalogPricing(p, Date.now(), wholesaleTier ? { ...wholesaleTier, qty: item.qty } : undefined).price + (variant?.priceDelta ?? 0),
    );
    return sum + unitPrice * item.qty;
  }, 0);
  const anyWholesaleLine = validItems.some((item) => {
    const p = productsById[item.productId];
    return (
      p &&
      resolveCatalogPricing(p, Date.now(), wholesaleTier ? { ...wholesaleTier, qty: item.qty } : undefined).wholesaleApplied != null
    );
  });

  const { coupon, discount } = useCartCouponSync({
    subtotal,
    productsReady: productsQuery.isSuccess,
  });
  const total = Math.max(0, subtotal - discount);
  const vatRate = settings?.vatRate ?? 20;
  const vatAmount = computeIncludedVat(total, vatRate);
  const freeShipping = computeFreeShippingProgress(
    subtotal,
    settings?.freeShippingThreshold ?? 50000,
  );
  // Run D: wholesale minimum-order notice for tagged customers.
  const wholesaleMinOrder = settings?.wholesaleMinOrderValue;
  const belowWholesaleMin =
    Boolean(wholesaleTier?.group) &&
    typeof wholesaleMinOrder === 'number' &&
    wholesaleMinOrder > 0 &&
    subtotal < wholesaleMinOrder;

  const handleCheckout = () => {
    setCartOpen(false);
    navigate('/checkout');
  };

  const handleOpenPage = () => {
    setCartOpen(false);
    navigate('/cart');
  };

  return (
    <Sheet open={cartOpen} onOpenChange={setCartOpen}>
      <SheetContent side="right" showCloseButton={false} className="flex flex-col gap-0 overflow-hidden p-0 duration-(--motion-drawer) motion-reduce:transition-none data-[side=right]:w-full data-[side=right]:rounded-none data-[side=right]:sm:max-w-[440px] data-[side=right]:sm:rounded-l-hero [&_button]:min-h-11">
        <SheetHeader className="flex shrink-0 flex-row items-center justify-between gap-3 border-b border-border-subtle px-4 py-4 sm:px-5">
          <SheetTitle className="flex items-center gap-2 font-heading text-h4 text-ink">
            <ShoppingCart className="size-5 shrink-0 text-emerald-800" aria-hidden="true" />
            <span>{t('cart.title')}</span>
            <motion.span
              key={items.reduce((count, item) => count + item.qty, 0)}
              initial={mountedRef.current && !prefersReduced ? { scale: 1.15 } : false}
              animate={{ scale: 1 }}
              transition={{ duration: prefersReduced ? 0 : MOTION_DURATION.instant, ease: LUMEX_EASE }}
              aria-live="polite"
              className="rounded-small bg-brand-800 px-2 py-1 text-micro font-bold text-white tabular-nums"
            >
              {items.reduce((count, item) => count + item.qty, 0)}
            </motion.span>
          </SheetTitle>
          <Button
            ref={closeBtnRef}
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setCartOpen(false)}
            aria-label={t('common.close')}
            className="size-11 rounded-control sm:size-11 [&_svg]:size-5"
          >
            <X className="size-5" aria-hidden="true" />
          </Button>
        </SheetHeader>

        {items.length > 0 && freeShipping.threshold > 0 && (
          <div className="shrink-0 space-y-2 border-b border-border-subtle bg-surface-warm px-4 py-3 sm:px-5">
            <div className="flex items-center gap-2 text-caption font-medium text-ink">
              <Truck className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
              <span>
                {freeShipping.qualified
                  ? t('cartExtra.freeShippingUnlocked')
                  : t('cartExtra.freeShippingProgress', {
                      amount: formatAmd(freeShipping.remaining),
                    })}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-border-subtle">
              <div
                className="h-full w-full origin-left rounded-full bg-emerald-600 transition-transform duration-(--motion-standard) ease-out motion-reduce:transition-none"
                style={{
                  transform: `scaleX(${Math.max(0, Math.min(100, freeShipping.percent)) / 100})`,
                }}
              />
            </div>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">
          {items.length === 0 ? (
            <div className="py-3">
              <EmptyState
                compact
                icon={<ShoppingCart className="size-10" strokeWidth={1.75} aria-hidden="true" />}
                title={t('cart.empty')}
                description={t('cart.emptySubtitle')}
                action={
                  <Button
                    ref={emptyCtaRef}
                    type="button"
                    onClick={() => {
                      setCartOpen(false);
                      navigate('/catalog');
                    }}
                  >
                    {t('home.hero.ctaCatalog')}
                  </Button>
                }
              />
            </div>
          ) : productsQuery.isError ? (
            <ErrorState onRetry={() => void productsQuery.refetch()} />
          ) : productsQuery.isLoading && allProducts.length === 0 ? (
            <div className="space-y-3">
              {items.map((item) => (
                <Skeleton
                  key={`${item.productId}::${item.variantId ?? ''}`}
                  className="h-24 rounded-card border border-border-subtle"
                />
              ))}
            </div>
          ) : (
            <div className="space-y-3">
              <AnimatePresence initial={false}>
                {items.map((item) => {
                  const rowKey = `${item.productId}::${item.variantId ?? ''}`;
                  const rowIssues = issues.filter(
                    (issue) =>
                      issue.productId === item.productId &&
                      (issue.variantId ?? undefined) ===
                        (item.variantId ?? undefined),
                  );
                  return (
                    <motion.div
                      key={rowKey}
                      initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
                      transition={{
                        duration: prefersReduced ? 0 : MOTION_DURATION.micro,
                        ease: LUMEX_EASE,
                      }}
                    >
                      <CartRow
                        item={item}
                        product={productsById[item.productId]}
                        issues={rowIssues}
                        tier={wholesaleTier}
                        lang={lang}
                        onSetQty={handleSetQtyItem}
                        onRemove={handleRemoveItem}
                        onDismissPriceChange={updateExpectedPrice}
                      />
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          )}
        </div>

        {items.length > 0 && (
          <div className="safe-bottom-bar max-h-[50dvh] shrink-0 space-y-3 overflow-y-auto overscroll-contain border-t border-border-subtle bg-surface px-4 pt-4 sm:px-5">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-small text-ink-muted">
                  {t('cart.subtotal')}
                </span>
                <span
                  aria-live="polite"
                  className="text-small font-semibold text-ink"
                >
                  <Money amount={subtotal} />
                </span>
              </div>
              {anyWholesaleLine && (
                <p className="text-caption text-emerald-800">
                  {t('cart.wholesaleNote')}
                </p>
              )}
              {belowWholesaleMin && (
                <p
                  data-testid="cart-wholesale-min-order"
                  className="text-caption font-semibold text-amber-800"
                >
                  {t('cart.wholesaleMinOrder', {
                    remaining: formatAmd(wholesaleMinOrder! - subtotal),
                  })}
                </p>
              )}
              {coupon && discount > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-small text-emerald-800">
                    <span>
                      {t('checkout.summary.discount')} ({coupon.code})
                    </span>
                    <span className="font-semibold">
                      - <Money amount={discount} />
                    </span>
                  </div>
              )}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2">
                    <span className="text-small font-semibold text-ink">
                      {t('checkout.summary.total')}
                    </span>
                    <span
                      aria-live="polite"
                      className="text-price-lg text-ink"
                    >
                      <Money amount={total} />
                    </span>
                  </div>
              <p className="text-caption text-ink-muted">
                {t('cartExtra.vatIncludedNotice', {
                  rate: vatRate,
                  amount: formatAmd(vatAmount),
                })}
              </p>
              <p className="text-caption text-ink-muted">
                {t('cart.shippingNote')}
              </p>
            </div>

            <div className="space-y-2">
              <Button
                type="button"
                size="lg"
                disabled={productsQuery.isFetching || productsQuery.isError || validItems.length === 0 || hasBlockingIssues || belowWholesaleMin}
                onClick={handleCheckout}
                className="h-auto min-h-12 w-full whitespace-normal py-3 [&_svg]:size-6"
              >
                {t('cart.checkout')}
                <ArrowRight className="size-6" aria-hidden="true" />
              </Button>
              <div className="grid grid-cols-2 gap-2 [&_button]:h-auto [&_button]:whitespace-normal [&_button]:px-2 [&_button]:py-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleOpenPage}
                >
                  {t('cart.openPage')}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setCartOpen(false)}
                >
                  {t('cart.continue')}
                </Button>
              </div>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
