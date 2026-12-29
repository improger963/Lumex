import { memo, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { Check, GitCompareArrows, Heart, LoaderCircle, ShoppingCart, Star } from 'lucide-react';
import { toast } from 'sonner';
import { useWishlist } from '../../hooks/useCommerce';
import { useWholesaleTier } from '../../hooks/useCustomerPricingGroup';
import { overlayAuthoritativePrice, useAuthoritativePriceCard } from '../../hooks/usePricing';
import { useProductDeliveryEstimate } from '../../hooks/useDelivery';
import { LUMEX_EASE, MOTION_DURATION, useLumexReducedMotion } from '../../lib/motion';
import { queryKeys } from '../../lib/queryKeys';
import { resolveCatalogPricing } from '../../lib/pricing';
import { resolveStudioImageSrc } from '../../lib/studioImages';
import { catalogKeyFor, cn, getLocalized, productHref } from '../../lib/utils';
import { api } from '../../services/apiClient';
import type { Brand, Locale, PublicProduct } from '../../services/types';
import { useCartStore } from '../../store/cartStore';
import { useCompareStore } from '../../store/compareStore';
import { useUiStore } from '../../store/uiStore';
import { LumexImage } from '../common/LumexImage';
import { StateFeedbackSwap } from '../common/MotionPrimitives';
import { PriceBlock } from '../common/PriceBlock';
import { Button } from '../ui/button';
import { DeliveryChipView } from '../delivery/DeliveryChip';

type ProductCardProps = {
  product: PublicProduct;
  brand?: Brand;
  variant?: 'grid' | 'list';
  /** Above-the-fold cards load their image eagerly so it can become the LCP. */
  priority?: boolean;
};

function ProductCardInner({
  product,
  brand,
  variant = 'grid',
  priority = false,
}: ProductCardProps) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const addToCart = useCartStore((s) => s.add);
  const catalogKey = catalogKeyFor(product);
  const variantId = product.variantId ?? undefined;
  const inCart = useCartStore((s) =>
    s.items.some((item) =>
      item.productId === product.id &&
      (item.variantId ?? undefined) === variantId,
    ),
  );
  const { isWishlisted, toggle: toggleWishlist } = useWishlist();
  const compareIds = useCompareStore((s) => s.ids);
  const toggleCompare = useCompareStore((s) => s.toggle);
  const queryClient = useQueryClient();
  const wholesaleTier = useWholesaleTier();
  const prefersReduced = useLumexReducedMotion();
  const prefetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const addedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [wishlistPending, setWishlistPending] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const [priceHighlighted, setPriceHighlighted] = useState(false);
  const prevPriceRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (prefetchTimerRef.current) {
        clearTimeout(prefetchTimerRef.current);
      }
      if (addedTimerRef.current) {
        clearTimeout(addedTimerRef.current);
      }
    };
  }, []);

  const name = getLocalized(product.name, lang);
  const photos = product.images.map(resolveStudioImageSrc).filter(Boolean);
  const primaryImage = photos[0] ?? '';
  const alternateImage = photos.find((image) => image !== primaryImage) ?? '';
  // A single estimate feeds both the delivery chip and purchase availability:
  // on-order items stay buyable only while the store allows backorders.
  const deliveryEstimate = useProductDeliveryEstimate(product, 1);
  const isDiscontinued = product.availabilityType === 'discontinued';
  const isOutOfStock = deliveryEstimate
    ? !deliveryEstimate.available
    : product.stock <= 0;
  const resolved = resolveCatalogPricing(product, Date.now(), wholesaleTier);
  // V5 §38: in backend mode the server's authoritative card overlays the demo
  // figure so the storefront never shows a locally-computed price once the
  // commercial engine is live. In demo mode the card is null and everything
  // below is byte-for-byte the previous `resolved` behavior.
  const { data: priceCard } = useAuthoritativePriceCard(
    product.sellableType ?? 'product',
    product.sellableId ?? product.id,
  );
  const display = overlayAuthoritativePrice(
    {
      price: resolved.price,
      basePrice: resolved.pricing.basePrice,
      discountPercent: resolved.discountPercent,
      discountStatus: resolved.discountStatus,
    },
    priceCard,
  );
  const hasActiveDiscount =
    display.discountStatus === 'active' &&
    display.basePrice > display.price;
  const discountPercent = hasActiveDiscount ? display.discountPercent : 0;
  const wholesaleApplied = resolved.wholesaleApplied;
  const wholesaleLabel =
    wholesaleApplied?.group === 'vip'
      ? t('product.vipPriceLabel')
      : wholesaleApplied
        ? t('product.wholesalePriceLabel')
        : '';

  const wishlisted = isWishlisted(catalogKey);
  const compared = compareIds.includes(catalogKey);
  const reviewCount = product.reviewCount ?? 0;
  const ratingAvg = product.ratingAvg ?? 0;

  useEffect(() => {
    if (prevPriceRef.current !== null && prevPriceRef.current !== display.price) {
      setPriceHighlighted(true);
      const timer = setTimeout(() => setPriceHighlighted(false), 1200);
      prevPriceRef.current = display.price;
      return () => clearTimeout(timer);
    }
    prevPriceRef.current = display.price;
  }, [display.price]);

  const handleMouseEnter = () => {
    if (prefetchTimerRef.current) {
      clearTimeout(prefetchTimerRef.current);
    }
    prefetchTimerRef.current = setTimeout(() => {
      void queryClient.prefetchQuery({
        queryKey: queryKeys.product(product.slug),
        queryFn: () => api.getProduct(product.slug),
        staleTime: 30_000,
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
    addToCart(product.id, 1, { expectedPrice: display.price, variantId });
    setJustAdded(true);
    if (addedTimerRef.current) clearTimeout(addedTimerRef.current);
    addedTimerRef.current = setTimeout(() => setJustAdded(false), 1500);
    toast.success(t('toast.addedToCart'));
  };

  const handleToggleWishlist = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (wishlistPending) return;
    setWishlistPending(true);
    void toggleWishlist(catalogKey)
      .then((added) => {
        toast.success(added ? t('wishlist.addedToast') : t('wishlist.removedToast'));
      })
      .catch(() => toast.error(t('common.errorDescription')))
      .finally(() => setWishlistPending(false));
  };

  const handleToggleCompare = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const res = toggleCompare(catalogKey);
    if (res.limitReached) {
      toast.error(t('compare.limitReached'));
    }
  };

  const productUrl = productHref(product);

  const actionIconButtons = (
    <div className={cn('flex gap-1.5', variant === 'grid' ? 'flex-col' : 'flex-row')}>
      <motion.button
        type="button"
        onClick={handleToggleWishlist}
        whileTap={prefersReduced ? undefined : { scale: 0.9 }}
        aria-label={`${wishlisted ? t('wishlist.remove') : t('wishlist.add')}: ${name}`}
        title={wishlisted ? t('wishlist.remove') : t('wishlist.add')}
        aria-pressed={wishlisted}
        aria-busy={wishlistPending}
        disabled={wishlistPending}
        className={cn(
          'inline-flex size-9 items-center justify-center rounded-full transition-[background-color,color,box-shadow] duration-(--motion-button) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 focus-visible:ring-offset-1 [@media(pointer:coarse)]:size-11',
          wishlisted
            ? 'bg-lime-400 text-graphite-900 shadow-2'
            : 'bg-surface text-ink-secondary shadow-1 hover:bg-surface hover:text-ink hover:shadow-2',
        )}
      >
        {wishlistPending ? (
          <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        ) : (
          <motion.span
            key={wishlisted ? 'wish-on' : 'wish-off'}
            initial={prefersReduced ? false : { scale: 0.8 }}
            animate={{ scale: 1 }}
            transition={{ duration: prefersReduced ? 0 : MOTION_DURATION.micro, ease: LUMEX_EASE }}
            className="inline-flex"
          >
            <Heart className={cn('size-4', wishlisted && 'fill-current')} aria-hidden="true" />
          </motion.span>
        )}
      </motion.button>
      <motion.button
        type="button"
        onClick={handleToggleCompare}
        whileTap={prefersReduced ? undefined : { scale: 0.9 }}
        aria-label={`${compared ? t('compare.remove') : t('compare.add')}: ${name}`}
        title={compared ? t('compare.remove') : t('compare.add')}
        aria-pressed={compared}
        className={cn(
          'inline-flex size-9 items-center justify-center rounded-full transition-[background-color,color,box-shadow] duration-(--motion-button) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 focus-visible:ring-offset-1 [@media(pointer:coarse)]:size-11',
          compared
            ? 'bg-lime-400 text-graphite-900 shadow-2'
            : 'bg-surface text-ink-secondary shadow-1 hover:bg-surface hover:text-ink hover:shadow-2',
        )}
      >
        <motion.span
          key={compared ? 'cmp-on' : 'cmp-off'}
          initial={prefersReduced ? false : { scale: 0.8 }}
          animate={{ scale: 1 }}
          transition={{ duration: prefersReduced ? 0 : MOTION_DURATION.micro, ease: LUMEX_EASE }}
          className="inline-flex"
        >
          <GitCompareArrows className="size-4" aria-hidden="true" />
        </motion.span>
      </motion.button>
    </div>
  );

  if (variant === 'list') {
    return (
      <article
        data-scroll-anchor={catalogKey}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className="group/card grid min-w-0 grid-cols-[6rem_minmax(0,1fr)] items-start gap-3 rounded-card bg-surface p-3 shadow-1 ring-1 ring-border-subtle transition-[transform,box-shadow] duration-(--motion-image) ease-out hover:-translate-y-0.5 hover:shadow-3 motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4 sm:p-4 xl:grid-cols-[9rem_minmax(0,1fr)_11rem] xl:items-center"
      >
        <div className="relative aspect-square w-full overflow-hidden rounded-control bg-surface">
          <Link to={productUrl} className="block h-full w-full rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lime-700">
            <LumexImage
              src={primaryImage}
              alt={name}
              fit="contain"
              containPad=""
              surface="white"
              missingKind="product"
              sizes="(max-width: 479px) 96px, 144px"
              className="h-full w-full"
              imgClassName="transition-transform duration-(--motion-image) ease-out group-hover/card:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover/card:scale-100"
            />
          </Link>
          {discountPercent > 0 && (
            <span className="pointer-events-none absolute top-2 left-2 inline-flex items-center rounded-small bg-lime-100 px-2 py-1 font-sans text-caption font-bold leading-none text-ink tabular-nums">
              -{discountPercent}%
            </span>
          )}
          {isOutOfStock && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-surface/90 px-2 py-1.5 text-center text-caption font-semibold text-ink-muted backdrop-blur-sm">
              {isDiscontinued
                ? t('delivery.admin.availabilityDiscontinued')
                : t('product.outOfStock')}
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex min-h-5 flex-wrap items-center justify-between gap-x-2 gap-y-1">
            {brand ? (
              <span className="font-sans text-caption font-medium text-ink-muted">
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
            title={name}
            className="line-clamp-2 break-words rounded-control font-heading text-product text-ink transition-colors hover:text-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
          >
            {name}
          </Link>
          <p className="hidden text-small text-ink-muted sm:line-clamp-2">
            {getLocalized(product.description, lang)}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="break-all font-mono text-caption text-ink-muted">
              {t('product.sku')}: {product.sku}
            </span>
            <DeliveryChipView estimate={deliveryEstimate} variant="card" />
          </div>
        </div>

        <div className="col-span-2 flex min-w-0 flex-wrap items-end justify-between gap-3 xl:col-span-1 xl:flex-col xl:items-stretch">
          <div className="flex flex-col gap-1">
            <PriceBlock
              price={display.price}
              originalPrice={hasActiveDiscount ? display.basePrice : undefined}
              layout="column"
              size="card"
              className="xl:items-end"
            />
            {wholesaleApplied && (
              <span className="inline-flex w-fit items-center gap-1 rounded-full bg-lime-50 px-2 py-0.5 text-micro font-semibold text-lime-700">
                {wholesaleLabel}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 xl:justify-end">
            {actionIconButtons}
            <Button
              type="button"
              size="sm"
              disabled={isOutOfStock}
              onClick={handleAdd}
              aria-label={`${t('product.addToCart')}: ${name}`}
              className="min-h-11 gap-2 active:scale-[0.98] motion-reduce:transform-none [&_svg]:size-5"
            >
              <StateFeedbackSwap
                state={justAdded ? 'success' : 'idle'}
                stateKey={justAdded ? 'added' : inCart ? 'in-cart' : 'default'}
              >
                {justAdded || inCart ? <Check className="size-5" aria-hidden="true" /> : <ShoppingCart className="size-5" aria-hidden="true" />}
                <span>{t('product.addToCartShort')}</span>
              </StateFeedbackSwap>
            </Button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      data-scroll-anchor={catalogKey}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className="group group/card flex h-full min-w-0 flex-col overflow-hidden rounded-card bg-surface shadow-1 ring-1 ring-border-subtle/70 transition-[transform,box-shadow] duration-(--motion-hover) ease-out hover:-translate-y-0.5 hover:shadow-3 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
    >
      <div className="relative aspect-square w-full overflow-hidden bg-surface">
        <Link
          to={productUrl}
          className="relative block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lime-700"
        >
          <LumexImage
            src={primaryImage}
            alt={name}
            fit="contain"
            containPad=""
            surface="white"
            priority={priority}
            missingKind="product"
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 300px"
            className="h-full w-full"
            imgClassName={cn(
              'transition-transform duration-(--motion-image) ease-out group-hover/card:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover/card:scale-100',
              alternateImage &&
                'transition-[transform,opacity] group-hover/card:opacity-0 motion-reduce:group-hover/card:opacity-100',
            )}
          />
          {alternateImage && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full opacity-0 transition-opacity duration-(--motion-image) ease-out group-hover/card:opacity-100 motion-reduce:hidden">
              <LumexImage
                src={alternateImage}
                alt=""
                fit="contain"
                containPad=""
                surface="white"
                sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 300px"
                className="h-full w-full"
                imgClassName="scale-[1.03]"
              />
            </div>
          )}
        </Link>

        {discountPercent > 0 && (
          <span className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center rounded-small bg-lime-100 px-2 py-1 font-sans text-caption font-bold leading-none text-ink tabular-nums">
            -{discountPercent}%
          </span>
        )}

        <div className="absolute top-2.5 right-2.5 z-10">
          {actionIconButtons}
        </div>

        {isOutOfStock && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-surface/90 px-3 py-2 text-center text-caption font-semibold text-ink-muted backdrop-blur-sm">
            {isDiscontinued
              ? t('delivery.admin.availabilityDiscontinued')
              : t('product.outOfStock')}
          </div>
        )}

      </div>

      <div className="flex min-w-0 flex-1 flex-col justify-between gap-3 p-3 sm:p-5">
        <div className="space-y-1.5">
          <div className="flex min-h-4 flex-wrap items-center justify-between gap-x-2 gap-y-1">
            {brand ? (
              <p className="truncate font-sans text-micro font-semibold uppercase tracking-wide text-ink-muted">
                {brand.name}
              </p>
            ) : (
              <span />
            )}
            {reviewCount > 0 && (
              <span className="inline-flex shrink-0 items-center gap-1 text-caption text-ink-muted tabular-nums">
                <Star className="size-3.5 fill-status-warning text-status-warning" />
                <span className="font-semibold text-ink">{ratingAvg.toFixed(1)}</span>
                <span className="hidden sm:inline">({reviewCount})</span>
              </span>
            )}
          </div>
          <Link
            to={productUrl}
            title={name}
            className="line-clamp-2 block min-h-[2.9em] rounded-small font-heading text-product text-ink transition-colors duration-(--motion-button) hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-600"
          >
            {name}
          </Link>
          <div className="min-h-9 pt-0.5">
            <DeliveryChipView estimate={deliveryEstimate} variant="card" />
          </div>
        </div>

        <div className="mt-auto space-y-3 pt-1">
          <div
            className={cn(
              'rounded-small transition-colors duration-(--motion-standard) motion-reduce:transition-none',
              priceHighlighted && 'bg-lime-50/80 ring-1 ring-lime-600/40 px-1.5 -mx-1.5',
            )}
          >
            <PriceBlock
              price={display.price}
              originalPrice={hasActiveDiscount ? display.basePrice : undefined}
              size="card"
              layout="column"
              className="min-h-14"
            />
          </div>
          {wholesaleApplied && (
            <div className="-mt-1">
              <span className="inline-flex w-fit items-center gap-1 rounded-full bg-lime-50 px-2 py-0.5 text-micro font-semibold text-lime-700">
                {wholesaleLabel}
              </span>
            </div>
          )}
          <Button
            type="button"
            disabled={isOutOfStock}
            onClick={handleAdd}
            title={isOutOfStock ? t('product.outOfStock') : t('product.addToCart')}
            aria-label={`${isOutOfStock ? t('product.outOfStock') : t('product.addToCart')}: ${name}`}
            className="min-h-11 h-auto w-full min-w-0 gap-2 whitespace-normal px-2 py-2 active:scale-[0.98] motion-reduce:transform-none [&_svg]:size-5"
          >
            <StateFeedbackSwap
              state={justAdded ? 'success' : 'idle'}
              stateKey={justAdded ? 'added' : inCart && !isOutOfStock ? 'in-cart' : 'default'}
            >
              {(justAdded || inCart) && !isOutOfStock ? (
                <Check className="size-5 shrink-0" aria-hidden="true" />
              ) : (
                <ShoppingCart className="size-5 shrink-0" aria-hidden="true" />
              )}
              <span className="text-caption">{isOutOfStock ? t('product.outOfStock') : t('product.addToCartShort')}</span>
            </StateFeedbackSwap>
          </Button>
        </div>
      </div>
    </article>
  );
}

export const ProductCard = memo(ProductCardInner);
