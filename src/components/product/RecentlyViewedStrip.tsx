import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useBrands } from '../../hooks/useBrands';
import { useProductsByIds } from '../../hooks/useProducts';
import { useRecentlyViewedStore } from '../../store/recentlyViewedStore';
import { ProductCard } from './ProductCard';

type RecentlyViewedStripProps = {
  excludeProductId?: string;
  limit?: number;
};

export function RecentlyViewedStrip({
  excludeProductId,
  limit = 4,
}: RecentlyViewedStripProps) {
  const { t } = useTranslation();
  const rawIds = useRecentlyViewedStore((s) => s.ids);

  const ids = useMemo(
    () =>
      rawIds
        .filter((id) => Boolean(id) && id !== excludeProductId)
        .slice(0, limit),
    [rawIds, excludeProductId, limit],
  );

  const productsQuery = useProductsByIds(ids);
  const brandsQuery = useBrands();
  const products = productsQuery.data ?? [];
  const brands = brandsQuery.data ?? [];
  const brandsById = useMemo(
    () => Object.fromEntries(brands.map((b) => [b.id, b])),
    [brands],
  );

  const orderedProducts = useMemo(() => {
    const map = new Map(products.filter((p) => p.active).map((p) => [p.id, p]));
    return ids
      .map((id) => map.get(id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));
  }, [ids, products]);

  if (ids.length === 0 || orderedProducts.length === 0) {
    return null;
  }

  return (
    <section className="space-y-5 border-t border-border-subtle pt-10">
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-heading text-h3 font-bold tracking-tight text-ink">
          {t('cartExtra.recentlyViewed')}
        </h2>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {orderedProducts.map((product) => (
          <ProductCard
            key={product.id}
            product={product}
            brand={brandsById[product.brandId]}
          />
        ))}
      </div>
    </section>
  );
}
