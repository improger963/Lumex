import { memo, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { resolveProductPricing } from '../../lib/pricing';
import { cn, getLocalized } from '../../lib/utils';
import { api } from '../../services/apiClient';
import type { Brand, Locale, PublicProduct } from '../../services/types';
import { useCartStore } from '../../store/cartStore';
import { useUiStore } from '../../store/uiStore';
import { LumexImage } from '../common/LumexImage';
import { Money } from '../common/Money';
import { Spark } from '../common/Spark';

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
    addToCart(product.id, 1);
    toast.success(t('toast.addedToCart'));
  };

  const productUrl = `/product/${product.slug}`;

  if (variant === 'list') {
    return (
      <article
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className="group/card flex flex-col gap-4 rounded-xl border border-lumex-mist/85 bg-white p-4 lumex-specular transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-lumex-silver hover:shadow-hover motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:flex-row sm:items-center"
      >
        <div className="relative aspect-[4/5] w-full shrink-0 overflow-hidden rounded-md bg-lumex-sand sm:w-36">
          <Link to={productUrl} className="block h-full w-full">
            <LumexImage
              src={product.images[0] ?? ''}
              alt={name}
              className="h-full w-full"
              imgClassName="transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/card:scale-105 motion-reduce:transition-none motion-reduce:group-hover/card:scale-100"
            />
          </Link>
          {discountPercent > 0 && (
            <span className="pointer-events-none absolute top-2 left-2 inline-flex items-center gap-1 rounded-sm bg-lumex-graphite/92 px-2 py-0.5 font-mono text-[11px] font-semibold text-white tabular-nums">
              <Spark size={9} />
              <span>-{discountPercent}%</span>
            </span>
          )}
          {isOutOfStock && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-lumex-graphite/75 px-2 text-center text-caption font-semibold text-white">
              {t('product.outOfStock')}
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          {brand && (
            <span className="text-[11px] font-semibold tracking-[0.14em] text-lumex-stone uppercase">
              {brand.name}
            </span>
          )}
          <Link
            to={productUrl}
            className="font-heading text-base font-semibold text-lumex-graphite transition-colors hover:text-lumex-mint-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint-deep rounded-sm line-clamp-2"
          >
            {name}
          </Link>
          <p className="line-clamp-2 text-small text-lumex-stone">
            {getLocalized(product.description, lang)}
          </p>
          <span className="font-mono text-caption text-lumex-stone">
            {t('product.sku')}: {product.sku}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 sm:flex-col sm:items-end sm:justify-center">
          <div className="flex flex-col sm:items-end">
            <Money
              amount={resolved.price}
              className="text-lg font-semibold text-lumex-graphite"
            />
            {hasActiveDiscount && product.originalPrice && (
              <Money
                amount={product.originalPrice}
                className="text-[13px] text-lumex-silver line-through"
              />
            )}
          </div>
          <button
            type="button"
            disabled={isOutOfStock}
            onClick={handleAdd}
            aria-label={t('product.addToCart')}
            className={cn(
              'inline-flex h-11 sm:h-10 items-center gap-1.5 rounded-md px-4 text-small font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint-deep',
              isOutOfStock
                ? 'cursor-not-allowed bg-lumex-sand text-lumex-stone'
                : 'bg-lumex-dark-grad text-white hover:opacity-92',
            )}
          >
            <Plus className="size-4 text-lumex-mint" />
            <span>{t('product.addToCart')}</span>
          </button>
        </div>
      </article>
    );
  }

  return (
    <article
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className="group/card flex h-full flex-col overflow-hidden rounded-xl border border-lumex-mist/85 bg-white p-1.5 lumex-specular transition-[transform,box-shadow,border-color] duration-250 hover:-translate-y-0.5 hover:border-lumex-silver hover:shadow-hover motion-reduce:transition-none motion-reduce:hover:translate-y-0"
    >
      <div className="relative aspect-[4/5] w-full overflow-hidden rounded-lg bg-lumex-sand">
        <Link
          to={productUrl}
          className="relative block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lumex-mint-deep"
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
          <span className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-sm bg-lumex-graphite/92 px-2 py-0.5 font-mono text-[11px] font-semibold text-white tabular-nums shadow-soft">
            <Spark size={9} />
            <span>-{discountPercent}%</span>
          </span>
        )}

        {isOutOfStock && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-lumex-graphite/75 px-3 text-center text-small font-semibold text-white">
            {t('product.outOfStock')}
          </div>
        )}

        {!isOutOfStock && (
          <button
            type="button"
            onClick={handleAdd}
            aria-label={t('product.addToCart')}
            className="absolute inset-x-0 bottom-0 flex h-11 translate-y-0 sm:translate-y-full items-center justify-center gap-2 bg-lumex-graphite/95 backdrop-blur-sm text-small font-semibold text-white transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] sm:group-hover/card:translate-y-0 focus-visible:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lumex-mint-deep motion-reduce:translate-y-0 motion-reduce:transition-none"
          >
            <Plus className="size-4 text-lumex-mint" />
            <span>{t('product.addToCart')}</span>
          </button>
        )}
      </div>

      <div className="flex flex-1 flex-col justify-between gap-2.5 px-3 py-3.5 sm:px-3.5 sm:py-4">
        <div className="space-y-1">
          {brand && (
            <p className="truncate text-[11px] font-semibold tracking-[0.14em] text-lumex-stone uppercase">
              {brand.name}
            </p>
          )}
          <Link
            to={productUrl}
            className="block font-heading text-[15px] leading-snug font-semibold text-lumex-graphite transition-colors hover:text-lumex-mint-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint-deep rounded-sm line-clamp-2 sm:text-base"
          >
            {name}
          </Link>
        </div>

        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-t border-lumex-mist/60 pt-2.5">
          <Money
            amount={resolved.price}
            className="text-base font-semibold text-lumex-graphite sm:text-lg"
          />
          {hasActiveDiscount && product.originalPrice && (
            <Money
              amount={product.originalPrice}
              className="text-[13px] text-lumex-silver line-through"
            />
          )}
        </div>
      </div>
    </article>
  );
}

export const ProductCard = memo(ProductCardInner);
