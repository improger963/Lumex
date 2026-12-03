import { memo, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { GitCompareArrows, Heart, Plus, Star } from 'lucide-react';
import { toast } from 'sonner';
import { useWishlist } from '../../hooks/useCommerce';
import { resolveProductPricing } from '../../lib/pricing';
import { cn, getLocalized } from '../../lib/utils';
import { api } from '../../services/apiClient';
import type { Brand, Locale, PublicProduct } from '../../services/types';
import { useCartStore } from '../../store/cartStore';
import { useCompareStore } from '../../store/compareStore';
import { useUiStore } from '../../store/uiStore';
import { LumexImage } from '../common/LumexImage';
import { Money } from '../common/Money';

type ProductCardProps = {
  product: PublicProduct;
  brand?: Brand;
  variant?: 'grid' | 'list';
};

function ProductCardInner({
  product,
  brand,
  variant = 'grid',
}: ProductCardProps) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const addToCart = useCartStore((s) => s.add);
  const { isWishlisted, toggle: toggleWishlist } = useWishlist();
  const compareIds = useCompareStore((s) => s.ids);
  const toggleCompare = useCompareStore((s) => s.toggle);
  const queryClient = useQueryClient();
  const prefetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (prefetchTimerRef.current) {
        clearTimeout(prefetchTimerRef.current);
      }
    };
  }, []);

  const name = getLocalized(product.name, lang);
  const isOutOfStock = product.stock <= 0;
  const resolved = resolveProductPricing(product);
  const hasActiveDiscount =
    resolved.discountStatus === 'active' &&
    typeof product.originalPrice === 'number' &&
    product.originalPrice > resolved.price;
  const discountPercent = hasActiveDiscount ? resolved.discountPercent : 0;

  const wishlisted = isWishlisted(product.id);
  const compared = compareIds.includes(product.id);
  const reviewCount = product.reviewCount ?? 0;
  const ratingAvg = product.ratingAvg ?? 0;

  const handleMouseEnter = () => {
    if (prefetchTimerRef.current) {
      clearTimeout(prefetchTimerRef.current);
    }
    prefetchTimerRef.current = setTimeout(() => {
      void queryClient.prefetchQuery({
        queryKey: ['product', product.slug],
        queryFn: () => api.getProduct(product.slug),
        staleTime: 60_000,
      });
    }, 100);
  };

  const handleMouseLeave = () => {
    if (prefetchTimerRef.current) {
      clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = null;
    }
  };

  const handleAdd = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isOutOfStock) return;
    addToCart(product.id, 1, { expectedPrice: resolved.price });
    toast.success(t('toast.addedToCart'));
  };

  const handleToggleWishlist = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    void toggleWishlist(product.id).then((added) => {
      toast.success(added ? t('wishlist.addedToast') : t('wishlist.removedToast'));
    });
  };

  const handleToggleCompare = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const res = toggleCompare(product.id);
    if (res.limitReached) {
      toast.error(t('compare.limitReached'));
    }
  };

  const productUrl = `/product/${product.slug}`;

  const actionIconButtons = (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={handleToggleWishlist}
        aria-label={wishlisted ? t('wishlist.remove') : t('wishlist.add')}
        aria-pressed={wishlisted}
        className={cn(
          'inline-flex size-8 items-center justify-center rounded-xs border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500',
          wishlisted
            ? 'border-status-danger/40 bg-alabaster-50 text-status-danger shadow-1'
            : 'border-alabaster-200 bg-alabaster-50/90 text-ink-muted hover:border-alabaster-300 hover:text-ink shadow-1',
        )}
      >
        <Heart className={cn('size-3.5', wishlisted && 'fill-current')} />
      </button>
      <button
        type="button"
        onClick={handleToggleCompare}
        aria-label={compared ? t('compare.remove') : t('compare.add')}
        aria-pressed={compared}
        className={cn(
          'inline-flex size-8 items-center justify-center rounded-xs border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500',
          compared
            ? 'border-emerald-600/45 bg-emerald-50 text-emerald-700 shadow-1'
            : 'border-alabaster-200 bg-alabaster-50/90 text-ink-muted hover:border-alabaster-300 hover:text-ink shadow-1',
        )}
      >
        <GitCompareArrows className="size-3.5" />
      </button>
    </div>
  );

  if (variant === 'list') {
    return (
      <article
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className="group/card flex flex-col gap-4 rounded-md border border-alabaster-200 bg-alabaster-50 p-4 shadow-1 transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-alabaster-300 hover:shadow-2 motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:flex-row sm:items-center"
      >
        <div className="relative aspect-[4/5] w-full shrink-0 overflow-hidden rounded-xs bg-alabaster-100 sm:w-36">
          <Link to={productUrl} className="block h-full w-full">
            <LumexImage
              src={product.images[0] ?? ''}
              alt={name}
              className="h-full w-full"
              imgClassName="transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/card:scale-105 motion-reduce:transition-none motion-reduce:group-hover/card:scale-100"
            />
          </Link>
          {discountPercent > 0 && (
            <span className="pointer-events-none absolute top-2 left-2 inline-flex items-center rounded-xs bg-accent-brass px-2 py-0.5 font-mono text-[11px] font-semibold text-obsidian-950 tabular-nums shadow-1">
              -{discountPercent}%
            </span>
          )}
          {isOutOfStock && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-obsidian-950/75 px-2 text-center text-caption font-semibold text-alabaster-50">
              {t('product.outOfStock')}
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            {brand ? (
              <span className="font-mono text-[11px] font-semibold tracking-[0.14em] text-ink-muted uppercase">
                {brand.name}
              </span>
            ) : (
              <span />
            )}
            {reviewCount > 0 && (
              <span className="inline-flex items-center gap-1 font-mono text-caption text-ink-muted tabular-nums">
                <Star className="size-3 fill-accent-brass text-accent-brass" />
                <span className="font-semibold text-ink">{ratingAvg.toFixed(1)}</span>
                <span>({reviewCount})</span>
              </span>
            )}
          </div>
          <Link
            to={productUrl}
            className="line-clamp-2 rounded-xs font-heading text-base font-semibold text-ink transition-colors hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            {name}
          </Link>
          <p className="line-clamp-2 text-small text-ink-muted">
            {getLocalized(product.description, lang)}
          </p>
          <span className="font-mono text-caption text-ink-muted">
            {t('product.sku')}: {product.sku}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 sm:flex-col sm:items-end sm:justify-center">
          <div className="flex flex-col sm:items-end">
            <Money
              amount={resolved.price}
              className="text-lg font-semibold text-ink"
            />
            {hasActiveDiscount && product.originalPrice && (
              <Money
                amount={product.originalPrice}
                className="text-[13px] text-ink-subtle line-through"
              />
            )}
          </div>
          <div className="flex items-center gap-2">
            {actionIconButtons}
            <button
              type="button"
              disabled={isOutOfStock}
              onClick={handleAdd}
              aria-label={t('product.addToCart')}
              className={cn(
                'inline-flex h-11 items-center gap-1.5 rounded-md px-4 text-small font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 sm:h-10',
                isOutOfStock
                  ? 'cursor-not-allowed bg-alabaster-100 text-ink-muted'
                  : 'bg-obsidian-950 text-alabaster-50 hover:bg-emerald-600',
              )}
            >
              <Plus className="size-4 text-emerald-500" />
              <span>{t('product.addToCart')}</span>
            </button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className="group/card flex h-full flex-col overflow-hidden rounded-md border border-alabaster-200 bg-alabaster-50 shadow-1 transition-[transform,box-shadow,border-color] duration-250 hover:-translate-y-0.5 hover:border-alabaster-300 hover:shadow-2 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
    >
      <div className="relative aspect-[4/5] w-full overflow-hidden bg-alabaster-100">
        <Link
          to={productUrl}
          className="relative block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500"
          aria-label={name}
        >
          <LumexImage
            src={product.images[0] ?? ''}
            alt={name}
            className="h-full w-full"
            imgClassName={cn(
              'transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/card:scale-105 motion-reduce:transition-none motion-reduce:group-hover/card:scale-100',
              product.images[1] &&
                'transition-[transform,opacity] group-hover/card:opacity-0 motion-reduce:group-hover/card:opacity-100',
            )}
          />
          {product.images[1] && (
            <LumexImage
              src={product.images[1]}
              alt={name}
              className="pointer-events-none absolute inset-0 h-full w-full opacity-0 transition-opacity duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/card:opacity-100 motion-reduce:hidden"
              imgClassName="scale-105"
            />
          )}
        </Link>

        {discountPercent > 0 && (
          <span className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center rounded-xs bg-accent-brass px-2 py-0.5 font-mono text-[11px] font-semibold text-obsidian-950 tabular-nums shadow-1">
            -{discountPercent}%
          </span>
        )}

        <div className="absolute top-2.5 right-2.5 z-10">
          {actionIconButtons}
        </div>

        {isOutOfStock && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-obsidian-950/75 px-3 text-center text-small font-semibold text-alabaster-50">
            {t('product.outOfStock')}
          </div>
        )}

        {!isOutOfStock && (
          <button
            type="button"
            onClick={handleAdd}
            aria-label={t('product.addToCart')}
            className="absolute inset-x-0 bottom-0 flex h-10 sm:h-11 translate-y-0 items-center justify-center gap-1.5 bg-obsidian-950/95 px-2 text-center text-[11px] leading-tight font-semibold text-alabaster-50 backdrop-blur-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-emerald-600 focus-visible:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500 sm:gap-2 sm:text-small sm:translate-y-full sm:group-hover/card:translate-y-0 motion-reduce:translate-y-0 motion-reduce:transition-none"
          >
            <Plus className="size-3.5 shrink-0 text-emerald-500 sm:size-4" />
            <span>{t('product.addToCart')}</span>
          </button>
        )}
      </div>

      <div className="flex flex-1 flex-col justify-between gap-2.5 px-4 py-4">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            {brand ? (
              <p className="truncate font-mono text-[11px] font-semibold tracking-[0.14em] text-ink-muted uppercase">
                {brand.name}
              </p>
            ) : (
              <span />
            )}
            {reviewCount > 0 && (
              <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] text-ink-muted tabular-nums">
                <Star className="size-3 fill-accent-brass text-accent-brass" />
                <span className="font-semibold text-ink">{ratingAvg.toFixed(1)}</span>
                <span>({reviewCount})</span>
              </span>
            )}
          </div>
          <Link
            to={productUrl}
            className="line-clamp-2 block rounded-xs font-heading text-[15px] leading-snug font-semibold text-ink transition-colors hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 sm:text-base"
          >
            {name}
          </Link>
        </div>

        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-t border-alabaster-200 pt-2.5">
          <Money
            amount={resolved.price}
            className="text-base font-semibold text-ink sm:text-lg"
          />
          {hasActiveDiscount && product.originalPrice && (
            <Money
              amount={product.originalPrice}
              className="text-[13px] text-ink-subtle line-through"
            />
          )}
        </div>
      </div>
    </article>
  );
}

export const ProductCard = memo(ProductCardInner);
