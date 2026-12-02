import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';
import type { Brand, PublicProduct } from '../../services/types';
import { EmptyState } from '../common/EmptyState';
import { SkeletonCard } from '../common/SkeletonCard';
import { StaggerItem, StaggerList } from '../common/StaggerList';
import { ProductCard } from './ProductCard';

type ProductGridProps = {
  products: PublicProduct[];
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
          <SkeletonCard
            key={idx}
            style={{ animationDelay: `${Math.min(idx, 7) * 50}ms` }}
          />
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
