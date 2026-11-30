import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';
import type { Brand, Product } from '../../services/types';
import { EmptyState } from '../common/EmptyState';
import { StaggerItem, StaggerList } from '../common/StaggerList';
import { Skeleton } from '../ui/skeleton';
import { ProductCard } from './ProductCard';

type ProductGridProps = {
  products: Product[];
  loading?: boolean;
  skeletonCount?: number;
  emptyState?: ReactNode;
  cols?: 3 | 4;
  viewMode?: 'grid' | 'list';
  brandsById?: Record<string, Brand>;
  staggerKey?: string;
};

export function ProductGrid({
  products,
  loading = false,
  skeletonCount = 12,
  emptyState,
  cols = 4,
  viewMode = 'grid',
  brandsById,
  staggerKey,
}: ProductGridProps) {
  const gridColsClass =
    viewMode === 'list'
      ? 'grid-cols-1'
      : cols === 3
        ? 'grid-cols-2 md:grid-cols-3'
        : 'grid-cols-2 md:grid-cols-3 lg:grid-cols-4';

  if (loading) {
    return (
      <div className={cn('grid gap-4 sm:gap-6', gridColsClass)}>
        {Array.from({ length: skeletonCount }).map((_, idx) => (
          <div
            key={idx}
            className="overflow-hidden rounded-lg border border-lumex-mist bg-white p-3.5 shadow-soft space-y-3"
          >
            <Skeleton className="aspect-square w-full rounded-md" />
            <Skeleton className="h-3 w-1/3" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-5 w-1/2" />
          </div>
        ))}
      </div>
    );
  }

  if (products.length === 0) {
    return <>{emptyState ?? <EmptyState />}</>;
  }

  return (
    <StaggerList
      key={staggerKey}
      className={cn('grid gap-4 sm:gap-6', gridColsClass)}
    >
      {products.map((product) => (
        <StaggerItem key={product.id} className="h-full">
          <ProductCard
            product={product}
            brand={brandsById?.[product.brandId]}
            variant={viewMode}
          />
        </StaggerItem>
      ))}
    </StaggerList>
  );
}
