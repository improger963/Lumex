import type { ReactNode } from 'react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { PriceCardBatchProvider } from '../../hooks/usePriceCardBatch';
import { cn } from '../../lib/utils';
import type { Brand, PublicProduct } from '../../services/types';
import { EmptyState } from '../common/EmptyState';
import { InlineProgressTrack } from '../common/MotionPrimitives';
import { SkeletonCard } from '../common/SkeletonCard';
import { StaggerItem, StaggerList } from '../common/StaggerList';
import { ProductCard } from './ProductCard';

type ProductGridProps = {
  products: PublicProduct[];
  loading?: boolean;
  isFetching?: boolean;
  isPlaceholderData?: boolean;
  skeletonCount?: number;
  emptyState?: ReactNode;
  cols?: 3 | 4 | 'catalog';
  viewMode?: 'grid' | 'list';
  mobileScrollSnap?: boolean;
  brandsById?: Record<string, Brand>;
  staggerKey?: string;
  /** Leading cards whose image is above the fold and must load eagerly (LCP). */
  priorityCount?: number;
};

export function ProductGrid({
  products,
  loading = false,
  isFetching = false,
  isPlaceholderData = false,
  skeletonCount = 12,
  emptyState,
  cols = 4,
  viewMode = 'grid',
  mobileScrollSnap = false,
  brandsById,
  staggerKey,
  priorityCount = 0,
}: ProductGridProps) {
  const { t } = useTranslation();
  // One batched authoritative price-card read for the whole visible grid instead
  // of one request per card (see usePriceCardBatch).
  const priceCardItems = useMemo(
    () => products.map((product) => product.catalogKey
      ?? `${product.sellableType ?? 'product'}:${product.sellableId ?? product.id}`),
    [products],
  );
  const gridColsClass =
    viewMode === 'list'
      ? 'grid-cols-1'
      : cols === 'catalog'
        ? 'grid-cols-2 md:grid-cols-3 xl:grid-cols-4'
        : cols === 3
          ? 'grid-cols-2 md:grid-cols-3'
          : 'grid-cols-2 md:grid-cols-3 lg:grid-cols-4';

  const snapMobileClass =
    mobileScrollSnap && viewMode === 'grid'
      ? 'max-md:flex max-md:flex-nowrap max-md:overflow-x-auto max-md:overscroll-x-contain max-md:snap-x max-md:snap-proximity max-md:pb-3 max-md:[&>*]:w-[72vw] max-md:[&>*]:max-w-[272px] max-md:[&>*]:shrink-0 max-md:[&>*]:snap-start md:grid'
      : 'grid';

  if (!loading && products.length === 0) {
    return <>{emptyState ?? <EmptyState />}</>;
  }

  return (
    <PriceCardBatchProvider items={priceCardItems}>
      <div className="space-y-2" aria-busy={loading || undefined}>
        <div className="h-0.5 w-full">
          <InlineProgressTrack active={isFetching && !loading} label={t('common.loading')} />
        </div>
        {loading && <span role="status" className="sr-only">{t('common.loading')}</span>}
        <StaggerList
          key={staggerKey}
          immediate={loading || priorityCount > 0}
          className={cn(
            'gap-3 transition-opacity duration-(--motion-standard) motion-reduce:transition-none md:gap-4 lg:gap-5 xl:gap-6',
            snapMobileClass,
            gridColsClass,
            isPlaceholderData && isFetching ? 'opacity-70' : 'opacity-100',
          )}
        >
          {loading ? (
            <>
              {Array.from({ length: skeletonCount }, (_, index) => (
                <SkeletonCard
                  key={index}
                  variant={viewMode}
                  style={{ animationDelay: `${Math.min(index, 7) * 50}ms` }}
                />
              ))}
            </>
          ) : products.map((product, index) => (
            <StaggerItem key={product.catalogKey ?? `${product.sellableType ?? 'product'}:${product.sellableId ?? product.id}`} immediate={index < priorityCount} className="h-full min-w-0">
              <ProductCard
                product={product}
                brand={brandsById?.[product.brandId]}
                variant={viewMode}
                priority={index < priorityCount}
              />
            </StaggerItem>
          ))}
        </StaggerList>
      </div>
    </PriceCardBatchProvider>
  );
}
