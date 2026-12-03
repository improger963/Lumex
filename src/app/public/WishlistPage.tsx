import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { EditorialHeader } from '../../components/common/EditorialHeader';
import { EmptyState } from '../../components/common/EmptyState';
import { ErrorState } from '../../components/common/ErrorState';
import { ProductGrid } from '../../components/product/ProductGrid';
import { Button } from '../../components/ui/button';
import { useBrands } from '../../hooks/useBrands';
import { useWishlist } from '../../hooks/useCommerce';
import { useProductsByIds } from '../../hooks/useProducts';
import { usePageSeo } from '../../lib/seo';
import type { Brand } from '../../services/types';

export function WishlistPage() {
  const { t } = useTranslation();
  const { items: wishlistIds, hydrated } = useWishlist();
  const brandsQuery = useBrands();
  const productsQuery = useProductsByIds(wishlistIds, true);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://lumex.am';
  usePageSeo({
    title: `${t('wishlist.title')} — LUMEX`,
    description: t('wishlist.emptyDesc'),
    canonical: `${origin}/wishlist`,
    robots: 'noindex,follow',
  });

  const brandsById = useMemo(() => {
    const map: Record<string, Brand> = {};
    for (const b of brandsQuery.data ?? []) map[b.id] = b;
    return map;
  }, [brandsQuery.data]);

  const orderedProducts = useMemo(() => {
    const byId = new Map((productsQuery.data ?? []).map((p) => [p.id, p]));
    return wishlistIds
      .map((id) => byId.get(id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));
  }, [productsQuery.data, wishlistIds]);

  const isLoading = !hydrated || (wishlistIds.length > 0 && productsQuery.isLoading);

  return (
    <div className="space-y-8">
      <Breadcrumbs
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: t('wishlist.title') },
        ]}
      />

      <EditorialHeader
        eyebrow={t('wishlist.title')}
        title={t('wishlist.title')}
      />

      {productsQuery.isError ? (
        <ErrorState onRetry={() => void productsQuery.refetch()} />
      ) : wishlistIds.length === 0 && hydrated ? (
        <EmptyState
          title={t('wishlist.emptyTitle')}
          description={t('wishlist.emptyDesc')}
          action={
            <Link to="/catalog">
              <Button>{t('nav.catalog')}</Button>
            </Link>
          }
        />
      ) : (
        <ProductGrid
          products={orderedProducts}
          loading={isLoading}
          skeletonCount={4}
          cols={4}
          brandsById={brandsById}
          emptyState={
            <EmptyState
              title={t('wishlist.emptyTitle')}
              description={t('wishlist.emptyDesc')}
              action={
                <Link to="/catalog">
                  <Button>{t('nav.catalog')}</Button>
                </Link>
              }
            />
          }
        />
      )}
    </div>
  );
}
