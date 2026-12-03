import { memo, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Minus, Plus, ShoppingBag, Trash2, Truck, X } from 'lucide-react';
import { useCartValidation } from '../../hooks/useCommerce';
import { useProductsByIds } from '../../hooks/useProducts';
import { useCartCouponSync } from '../../hooks/useCartCouponSync';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { useCartStore, type CartItem } from '../../store/cartStore';
import { useUiStore } from '../../store/uiStore';
import {
  computeFreeShippingProgress,
  computeIncludedVat,
} from '../../lib/pricing';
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
import { EmptyState } from '../common/EmptyState';
import { LumexImage } from '../common/LumexImage';
import { Money } from '../common/Money';

type CartRowProps = {
  item: CartItem;
  product?: PublicProduct;
  issues: CartValidationLineIssue[];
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
  lang,
  onSetQty,
  onRemove,
  onDismissPriceChange,
}: CartRowProps) {
  const { t } = useTranslation();
  const [confirmingRemove, setConfirmingRemove] = useState(false);

  if (!product || !product.active) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-card border border-status-danger/30 bg-status-danger/5 p-3.5 text-small">
        <div className="space-y-0.5">
          <p className="font-medium text-ink">{t('cartExtra.issueUnavailable')}</p>
          <p className="font-mono text-caption text-ink-muted">ID: {item.productId}</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => onRemove(item.productId, item.variantId)}
          className="text-status-danger hover:bg-status-danger/10 hover:text-status-danger"
        >
          <Trash2 className="size-4" />
          <span className="sr-only">{t('cart.remove')}</span>
        </Button>
      </div>
    );
  }

  const name = getLocalized(product.name, lang);
  const variant = item.variantId
    ? product.variants?.find((v) => v.id === item.variantId)
    : undefined;
  const unitPrice = Math.max(10, product.price + (variant?.priceDelta ?? 0));
  const availableStock = variant?.stock ?? product.stock;
  const maxStock = Math.max(1, availableStock);
  const lineTotal = unitPrice * item.qty;

  return (
    <div className="space-y-2 rounded-card border border-border-subtle bg-surface p-3.5 shadow-1 transition-colors">
      <div className="flex items-center gap-3">
        <div className="size-16 shrink-0 overflow-hidden rounded-control bg-surface-muted">
          <LumexImage
            src={product.images[0] || ''}
            alt={name}
            className="size-full object-cover"
          />
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          <Link
            to={`/product/${product.slug}`}
            className="line-clamp-2 text-small font-semibold text-ink underline-offset-4 hover:underline hover:decoration-emerald-600"
          >
            {name}
          </Link>
          {variant && (
            <p className="text-caption text-ink-muted">
              {getLocalized(variant.label, lang)}
            </p>
          )}
          <div className="flex items-center justify-between">
            <Money amount={unitPrice} className="text-small font-medium text-ink-muted" />
            <div className="flex items-center gap-1 rounded-full border border-border-strong bg-surface-muted p-0.5">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-9 rounded-full sm:size-7 [@media(pointer:coarse)]:size-11"
                onClick={() => onSetQty(item.productId, item.qty - 1, item.variantId)}
                aria-label={t('product.decreaseQty')}
              >
                <Minus className="size-3.5 sm:size-3" />
              </Button>
              <span className="w-7 text-center text-small font-semibold tabular-nums">
                {item.qty}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-9 rounded-full sm:size-7 [@media(pointer:coarse)]:size-11"
                disabled={availableStock <= 0 || item.qty >= maxStock}
                onClick={() => onSetQty(item.productId, item.qty + 1, item.variantId)}
                aria-label={t('product.increaseQty')}
              >
                <Plus className="size-3.5 sm:size-3" />
              </Button>
            </div>
          </div>
          <div className="flex items-center justify-between pt-0.5">
            <span className="text-small font-bold text-ink">
              <Money amount={lineTotal} />
            </span>

            {confirmingRemove ? (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-caption font-medium text-status-danger">
                  {t('cart.removeConfirm')}?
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
              </div>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                aria-label={t('cart.remove')}
                className="h-9 rounded-full text-ink-muted hover:text-status-danger sm:h-7 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11"
                onClick={() => setConfirmingRemove(true)}
              >
                <Trash2 className="size-4 sm:size-3.5" />
              </Button>
            )}
          </div>
        </div>
      </div>

      {issues.map((issue) => (
        <div
          key={`${issue.type}-${issue.availableStock}-${issue.currentPrice ?? 0}`}
          className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-status-warning/35 bg-status-warning/10 px-2.5 py-1.5 text-caption text-ink"
        >
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="size-3.5 shrink-0 text-status-warning" />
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
              className="h-6 px-2 text-status-danger"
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
              className="h-6 px-2"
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
              className="h-6 px-2"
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
  const lang = useUiStore((s) => s.lang) as Locale;
  const cartOpen = useUiStore((s) => s.cartOpen);
  const setCartOpen = useUiStore((s) => s.setCartOpen);

  const items = useCartStore((s) => s.items);
  const remove = useCartStore((s) => s.remove);
  const setQty = useCartStore((s) => s.setQty);
  const updateExpectedPrice = useCartStore((s) => s.updateExpectedPrice);

  const cartProductIds = useMemo(
    () => items.map((i) => i.productId),
    [items],
  );
  const productsQuery = useProductsByIds(cartProductIds);
  const validationQuery = useCartValidation(items, cartOpen);
  const { data: settings } = useStoreSettings();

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
    const unitPrice = Math.max(10, p.price + (variant?.priceDelta ?? 0));
    return sum + unitPrice * item.qty;
  }, 0);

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
      <SheetContent side="right" className="flex w-full flex-col p-0 sm:max-w-md">
        <SheetHeader className="flex flex-row items-center justify-between border-b border-border-subtle px-5 py-4">
          <SheetTitle className="flex items-center gap-2 font-heading text-xl font-bold text-ink">
            <ShoppingBag className="size-5 text-emerald-700" />
            <span>{t('cart.title')}</span>
            <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-bold text-white tabular-nums">
              {items.length}
            </span>
          </SheetTitle>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setCartOpen(false)}
            aria-label={t('common.close')}
            className="size-11 rounded-full sm:size-9"
          >
            <X className="size-5" />
          </Button>
        </SheetHeader>

        {items.length > 0 && freeShipping.threshold > 0 && (
          <div className="space-y-2 border-b border-border-subtle bg-surface-muted/70 px-5 py-3">
            <div className="flex items-center gap-2 text-caption font-medium text-ink">
              <Truck className="size-3.5 shrink-0 text-emerald-700" />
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
                className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                style={{ width: `${freeShipping.percent}%` }}
              />
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto overscroll-contain p-5">
          {items.length === 0 ? (
            <div className="flex h-full items-center justify-center py-8">
              <EmptyState
                title={t('cart.empty')}
                description={t('cart.emptySubtitle')}
                action={
                  <Button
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
          ) : productsQuery.isLoading && allProducts.length === 0 ? (
            <div className="space-y-3">
              {items.map((item) => (
                <div
                  key={`${item.productId}::${item.variantId ?? ''}`}
                  className="h-24 animate-pulse rounded-card border border-border-subtle bg-surface-muted"
                />
              ))}
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item) => {
                const rowIssues = issues.filter(
                  (issue) =>
                    issue.productId === item.productId &&
                    (issue.variantId ?? undefined) ===
                      (item.variantId ?? undefined),
                );
                return (
                  <CartRow
                    key={`${item.productId}::${item.variantId ?? ''}`}
                    item={item}
                    product={productsById[item.productId]}
                    issues={rowIssues}
                    lang={lang}
                    onSetQty={setQty}
                    onRemove={remove}
                    onDismissPriceChange={updateExpectedPrice}
                  />
                );
              })}
            </div>
          )}
        </div>

        {items.length > 0 && (
          <div className="safe-bottom-bar space-y-4 border-t border-border-subtle bg-surface-muted/60 p-4 sm:p-5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-small text-ink-muted">
                  {t('cart.subtotal')}
                </span>
                <span
                  aria-live="polite"
                  className="text-lg font-bold text-ink"
                >
                  <Money amount={subtotal} />
                </span>
              </div>
              {coupon && discount > 0 && (
                <>
                  <div className="flex items-center justify-between text-small text-emerald-700">
                    <span>
                      {t('checkout.summary.discount')} ({coupon.code})
                    </span>
                    <span className="font-semibold">
                      - <Money amount={discount} />
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-border-subtle pt-1.5">
                    <span className="text-small font-semibold text-ink">
                      {t('checkout.summary.total')}
                    </span>
                    <span
                      aria-live="polite"
                      className="text-lg font-bold text-ink"
                    >
                      <Money amount={total} />
                    </span>
                  </div>
                </>
              )}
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
                disabled={validItems.length === 0 || hasBlockingIssues}
                onClick={handleCheckout}
                className="w-full"
              >
                {t('cart.checkout')}
              </Button>
              <div className="grid grid-cols-2 gap-2">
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
