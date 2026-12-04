import { memo, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { GitCompareArrows, Heart, Plus, Star } from 'lucide-react';
import { toast } from 'sonner';
import { useWishlist } from '../../hooks/useCommerce';
import { useProductDeliveryEstimate } from '../../hooks/useDelivery';
import { resolveProductPricing } from '../../lib/pricing';
import { cn, getLocalized } from '../../lib/utils';
import { api } from '../../services/apiClient';
import type { Brand, Locale, PublicProduct } from '../../services/types';
import { useCartStore } from '../../store/cartStore';
import { useCompareStore } from '../../store/compareStore';
import { useUiStore } from '../../store/uiStore';
import { LumexImage } from '../common/LumexImage';
import { PriceBlock } from '../common/PriceBlock';
import { DeliveryChipView } from '../delivery/DeliveryChip';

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
  // A single estimate feeds both the delivery chip and purchase availability:
  // on-order items stay buyable only while the store allows backorders.
  const deliveryEstimate = useProductDeliveryEstimate(product, 1);
  const isDiscontinued = product.availabilityType === 'discontinued';
  const isOutOfStock = deliveryEstimate
    ? !deliveryEstimate.available
    : product.stock <= 0;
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
    <div className="flex flex-col items-end gap-1.5 sm:flex-row sm:items-center">
      <button
        type="button"
        onClick={handleToggleWishlist}
        aria-label={wishlisted ? t('wishlist.remove') : t('wishlist.add')}
        aria-pressed={wishlisted}
        className={cn(
          'inline-flex size-9 items-center justify-center rounded-full border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 [@media(pointer:coarse)]:size-11',
          wishlisted
            ? 'border-status-danger/30 bg-surface text-status-danger shadow-1'
            : 'border-border-subtle bg-surface/90 text-ink-muted backdrop-blur-sm hover:border-border-strong hover:text-ink shadow-1',
        )}
      >
        <Heart className={cn('size-4 sm:size-3.5', wishlisted && 'fill-current')} />
      </button>
      <button
        type="button"
        onClick={handleToggleCompare}
        aria-label={compared ? t('compare.remove') : t('compare.add')}
        aria-pressed={compared}
        className={cn(
          'inline-flex size-9 items-center justify-center rounded-full border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 [@media(pointer:coarse)]:size-11',
          compared
            ? 'border-emerald-200 bg-emerald-50 text-emerald-800 shadow-1'
            : 'border-border-subtle bg-surface/90 text-ink-muted backdrop-blur-sm hover:border-border-strong hover:text-ink shadow-1',
        )}
      >
        <GitCompareArrows className="size-4 sm:size-3.5" />
      </button>
    </div>
  );

  if (variant === 'list') {
    return (
      <article
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className="group/card flex flex-col gap-4 rounded-card border border-border-subtle bg-surface p-4 shadow-1 transition-all duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-2 motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:flex-row sm:items-center"
      >
        <div className="relative aspect-[4/5] w-full shrink-0 overflow-hidden rounded-control bg-surface-muted sm:w-36">
          <Link to={productUrl} className="block h-full w-full">
            <LumexImage
              src={product.images[0] ?? ''}
              alt={name}
              className="h-full w-full"
              imgClassName="transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/card:scale-105 motion-reduce:transition-none motion-reduce:group-hover/card:scale-100"
            />
          </Link>
          {discountPercent > 0 && (
            <span className="pointer-events-none absolute top-2 left-2 inline-flex items-center rounded-full bg-status-danger px-2.5 py-0.5 font-sans text-[11px] font-bold text-white tabular-nums shadow-1">
              -{discountPercent}%
            </span>
          )}
          {isOutOfStock && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-obsidian-900/70 px-2 text-center text-caption font-semibold text-white">
              {isDiscontinued
                ? t('delivery.admin.availabilityDiscontinued')
                : t('product.outOfStock')}
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            {brand ? (
              <span className="font-sans text-xs font-semibold tracking-wide text-ink-muted uppercase">
                {brand.name}
              </span>
            ) : (
              <span />
            )}
            {reviewCount > 0 && (
              <span className="inline-flex items-center gap-1 text-caption text-ink-muted tabular-nums">
                <Star className="size-3.5 fill-status-warning text-status-warning" />
                <span className="font-semibold text-ink">{ratingAvg.toFixed(1)}</span>
                <span>({reviewCount})</span>
              </span>
            )}
          </div>
          <Link
            to={productUrl}
            className="line-clamp-2 rounded-control font-heading text-base font-bold text-ink transition-colors hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            {name}
          </Link>
          <p className="line-clamp-2 text-small text-ink-muted">
            {getLocalized(product.description, lang)}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-caption text-ink-muted">
              {t('product.sku')}: {product.sku}
            </span>
            <DeliveryChipView estimate={deliveryEstimate} variant="inline" />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 sm:flex-col sm:items-end sm:justify-center">
          <PriceBlock
            price={resolved.price}
            originalPrice={hasActiveDiscount ? product.originalPrice : undefined}
            layout="column"
            align="end"
          />
          <div className="flex flex-wrap items-center gap-2">
            {actionIconButtons}
            <button
              type="button"
              disabled={isOutOfStock}
              onClick={handleAdd}
              aria-label={t('product.addToCart')}
              className={cn(
                'inline-flex h-11 items-center gap-1.5 rounded-control px-4 text-small font-semibold transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 sm:h-10',
                isOutOfStock
                  ? 'cursor-not-allowed bg-surface-muted text-ink-muted'
                  : 'bg-emerald-700 text-white shadow-1 hover:bg-emerald-800',
              )}
            >
              <Plus className="size-4" />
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
      className="group group/card flex h-full flex-col overflow-hidden rounded-card border border-border-subtle bg-surface shadow-1 transition-all duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-2 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
    >
      <div className="relative aspect-[4/5] w-full overflow-hidden bg-surface-muted">
        <Link
          to={productUrl}
          className="relative block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600"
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
          <span className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center rounded-full bg-status-danger px-2 py-0.5 font-sans text-[11px] font-bold text-white tabular-nums shadow-1 sm:top-3 sm:left-3 sm:px-2.5">
            -{discountPercent}%
          </span>
        )}

        <div className="absolute top-2.5 right-2.5 z-10 sm:top-3 sm:right-3">
          {actionIconButtons}
        </div>

        {isOutOfStock && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-obsidian-900/70 px-3 text-center text-small font-semibold text-white">
            {isDiscontinued
              ? t('delivery.admin.availabilityDiscontinued')
              : t('product.outOfStock')}
          </div>
        )}

        {!isOutOfStock && (
          <div className="lumex-touch-reveal pointer-events-none absolute inset-x-2.5 bottom-2.5 z-10 flex justify-center sm:inset-x-3 sm:bottom-3">
            <button
              type="button"
              onClick={handleAdd}
              aria-label={t('product.addToCart')}
              className="pointer-events-auto flex h-11 w-full items-center justify-center gap-1.5 rounded-control bg-emerald-700 px-3 text-center text-xs font-semibold text-white shadow-2 transition-all hover:bg-emerald-800 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 sm:h-10 sm:text-small"
            >
              <Plus className="size-4 shrink-0" />
              <span className="truncate">{t('product.addToCart')}</span>
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col justify-between gap-2 p-3 sm:gap-2.5 sm:p-4">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-1.5 sm:gap-2">
            {brand ? (
              <p className="truncate font-sans text-[11px] font-semibold tracking-wide text-ink-muted uppercase sm:text-xs">
                {brand.name}
              </p>
            ) : (
              <span />
            )}
            {reviewCount > 0 && (
              <span className="inline-flex shrink-0 items-center gap-1 text-xs text-ink-muted tabular-nums">
                <Star className="size-3.5 fill-status-warning text-status-warning" />
                <span className="font-semibold text-ink">{ratingAvg.toFixed(1)}</span>
                <span className="hidden sm:inline">({reviewCount})</span>
              </span>
            )}
          </div>
          <Link
            to={productUrl}
            className="line-clamp-2 block rounded-control font-heading text-small leading-snug font-bold text-ink transition-colors hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 sm:text-[15px]"
          >
            {name}
          </Link>
          <DeliveryChipView estimate={deliveryEstimate} className="mt-0.5" />
        </div>

        <PriceBlock
          price={resolved.price}
          originalPrice={hasActiveDiscount ? product.originalPrice : undefined}
          className="border-t border-border-subtle pt-2.5 sm:pt-3"
        />
      </div>
    </article>
  );
}

export const ProductCard = memo(ProductCardInner);
