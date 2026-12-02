import { memo, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import { useProductsByIds } from '../../hooks/useProducts';
import { useCartCouponSync } from '../../hooks/useCartCouponSync';
import { useCartStore, type CartItem } from '../../store/cartStore';
import { useUiStore } from '../../store/uiStore';
import { getLocalized } from '../../lib/utils';
import type { Locale, PublicProduct } from '../../services/types';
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
  lang: Locale;
  onSetQty: (productId: string, qty: number) => void;
  onRemove: (productId: string) => void;
};

const CartRow = memo(function CartRow({
  item,
  product,
  lang,
  onSetQty,
  onRemove,
}: CartRowProps) {
  const { t } = useTranslation();
  const [confirmingRemove, setConfirmingRemove] = useState(false);

  if (!product || !product.active) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-md border border-status-danger/30 bg-status-danger/5 p-3 text-small">
        <div className="space-y-0.5">
          <p className="font-medium text-ink">{t('cart.unavailable')}</p>
          <p className="font-mono text-caption text-ink-muted">ID: {item.productId}</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => onRemove(item.productId)}
          className="text-status-danger hover:bg-status-danger/10 hover:text-status-danger"
        >
          <Trash2 className="size-4" />
          <span className="sr-only">{t('cart.remove')}</span>
        </Button>
      </div>
    );
  }

  const name = getLocalized(product.name, lang);
  const maxStock = Math.max(1, product.stock);
  const lineTotal = product.price * item.qty;

  return (
    <div className="flex items-center gap-3 rounded-md border border-alabaster-200 bg-alabaster-50 p-3 shadow-1 transition-colors">
      <div className="size-16 shrink-0 overflow-hidden rounded-xs bg-alabaster-100">
        <LumexImage
          src={product.images[0] || ''}
          alt={name}
          className="size-full object-cover"
        />
      </div>

      <div className="min-w-0 flex-1 space-y-1">
        <Link
          to={`/product/${product.slug}`}
          className="line-clamp-2 text-small font-semibold text-ink underline-offset-4 hover:underline hover:decoration-emerald-600"
        >
          {name}
        </Link>
        <div className="flex items-center justify-between">
          <Money amount={product.price} className="text-small font-medium text-ink" />
          <div className="flex items-center gap-1 rounded-xs border border-alabaster-200 bg-alabaster-100 p-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-6 rounded-xs"
              onClick={() => onSetQty(item.productId, item.qty - 1)}
              aria-label={t('product.decreaseQty')}
            >
              <Minus className="size-3" />
            </Button>
            <span className="w-6 text-center font-mono text-small font-medium tabular-nums">
              {item.qty}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-6 rounded-xs"
              disabled={item.qty >= maxStock}
              onClick={() => onSetQty(item.productId, item.qty + 1)}
              aria-label={t('product.increaseQty')}
            >
              <Plus className="size-3" />
            </Button>
          </div>
        </div>
        <div className="flex items-center justify-between pt-1">
          <span className="text-caption font-medium text-ink">
            <Money amount={lineTotal} />
          </span>

          {confirmingRemove ? (
            <div className="flex items-center gap-1">
              <span className="text-caption font-medium text-status-danger">
                {t('cart.removeConfirm')}?
              </span>
              <Button
                type="button"
                variant="destructive"
                size="xs"
                onClick={() => onRemove(item.productId)}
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
              className="h-7 text-ink-muted hover:text-status-danger"
              onClick={() => setConfirmingRemove(true)}
            >
              <Trash2 className="size-3.5" />
            </Button>
          )}
        </div>
      </div>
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

  const cartProductIds = useMemo(
    () => items.map((i) => i.productId),
    [items],
  );
  const productsQuery = useProductsByIds(cartProductIds);
  const allProducts = productsQuery.data ?? [];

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

  const { coupon, discount } = useCartCouponSync({
    subtotal,
    productsReady: productsQuery.isSuccess,
  });
  const total = Math.max(0, subtotal - discount);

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
        <SheetHeader className="flex flex-row items-center justify-between border-b border-alabaster-200 px-5 py-4">
          <SheetTitle className="flex items-center gap-2 font-serif text-xl font-medium text-ink">
            <ShoppingBag className="size-5 text-ink" />
            <span>{t('cart.title')}</span>
            <span className="rounded-xs bg-emerald-600 px-2 py-0.5 font-mono text-[11px] font-semibold text-alabaster-50">
              {items.length}
            </span>
          </SheetTitle>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setCartOpen(false)}
            aria-label={t('common.close')}
          >
            <X className="size-5" />
          </Button>
        </SheetHeader>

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
                  key={item.productId}
                  className="h-24 animate-pulse rounded-md border border-alabaster-200 bg-alabaster-100"
                />
              ))}
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item) => (
                <CartRow
                  key={item.productId}
                  item={item}
                  product={productsById[item.productId]}
                  lang={lang}
                  onSetQty={setQty}
                  onRemove={remove}
                />
              ))}
            </div>
          )}
        </div>

        {items.length > 0 && (
          <div className="space-y-4 border-t border-alabaster-200 bg-alabaster-100 p-5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-small text-ink-muted">
                  {t('cart.subtotal')}
                </span>
                <span
                  aria-live="polite"
                  className="font-mono text-lg font-semibold text-ink"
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
                    <span className="font-mono font-medium">
                      - <Money amount={discount} />
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-alabaster-200 pt-1.5">
                    <span className="text-small font-semibold text-ink">
                      {t('checkout.summary.total')}
                    </span>
                    <span
                      aria-live="polite"
                      className="font-mono text-lg font-semibold text-ink"
                    >
                      <Money amount={total} />
                    </span>
                  </div>
                </>
              )}
              <p className="text-caption text-ink-muted">
                {t('cart.shippingNote')}
              </p>
            </div>

            <div className="space-y-2">
              <Button
                type="button"
                size="lg"
                disabled={validItems.length === 0}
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
