import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useBrands } from '../../hooks/useBrands';
import { useSellables } from '../../hooks/useProducts';
import { useRecentlyViewedStore } from '../../store/recentlyViewedStore';
import { ProductGrid } from './ProductGrid';
import { EditorialHeader } from '../common/EditorialHeader';
import { catalogKeyFor, normalizeCatalogKey } from '../../lib/utils';

type RecentlyViewedStripProps = {
  excludeProductId?: string;
  excludeProductIds?: string[];
  limit?: number;
  embedded?: boolean;
};

export function RecentlyViewedStrip({
  excludeProductId,
  excludeProductIds,
  limit = 4,
  embedded = false,
}: RecentlyViewedStripProps) {
  const { t } = useTranslation();
  const rawIds = useRecentlyViewedStore((s) => s.ids);

  const ids = useMemo(
    () =>
      Array.from(
        new Set(
          rawIds
            .map(normalizeCatalogKey)
            .filter((id) => Boolean(id) && id !== excludeProductId && !excludeProductIds?.includes(id)),
        ),
      ).slice(0, limit),
    [rawIds, excludeProductId, excludeProductIds, limit]
  );

  const productsQuery = useSellables(ids);
  const brandsQuery = useBrands();
  const products = productsQuery.data ?? [];
  const brands = brandsQuery.data ?? [];
  const brandsById = useMemo(
    () => Object.fromEntries(brands.map((b) => [b.id, b])),
    [brands],
  );

  const orderedProducts = useMemo(() => {
    const map = new Map(products.filter((p) => p.active).map((p) => [catalogKeyFor(p), p]));
    return ids
      .map((id) => map.get(id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));
  }, [ids, products]);

  if (ids.length === 0 || orderedProducts.length === 0) {
    return null;
  }

  return (
    <section className={embedded ? 'space-y-5' : 'space-y-5 border-t border-border-subtle pt-8 md:pt-10'}>
      <EditorialHeader size="compact" title={t('cartExtra.recentlyViewed')} />
      <ProductGrid products={orderedProducts} brandsById={brandsById} cols={4} mobileScrollSnap />
    </section>
  );
}
