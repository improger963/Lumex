import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Heart } from 'lucide-react';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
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
    title: t('wishlist.title'),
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
    <div className="min-w-0 space-y-5">
      <Breadcrumbs
        className="mb-4"
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: t('wishlist.title') },
        ]}
      />

      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-4">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1 className="font-heading text-section font-bold text-ink">{t('wishlist.title')}</h1>
          {hydrated && (
            <p className="text-small text-ink-muted" aria-live="polite">
              {t('wishlist.savedCount', { count: wishlistIds.length })}
            </p>
          )}
        </div>
        {wishlistIds.length > 0 && (
          <Link to="/catalog" className="inline-flex min-h-11 items-center gap-2 rounded-control text-small font-semibold text-emerald-700 hover:text-emerald-800">
            {t('nav.catalog')}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        )}
      </header>

      {hydrated && productsQuery.isSuccess && !productsQuery.isPlaceholderData && wishlistIds.length > orderedProducts.length && (
        <p role="status" className="rounded-control bg-surface-muted px-4 py-3 text-small text-ink-muted">
          {t('catalog.unavailableCount', { count: wishlistIds.length - orderedProducts.length })}
        </p>
      )}

      {productsQuery.isError ? (
        <ErrorState onRetry={() => void productsQuery.refetch()} />
      ) : wishlistIds.length === 0 && hydrated ? (
        <EmptyState
          compact
          icon={<Heart className="size-10" aria-hidden="true" strokeWidth={1.75} />}
          title={t('wishlist.emptyTitle')}
          description={t('wishlist.emptyDesc')}
          action={
            <Button nativeButton={false} render={<Link to="/catalog" />}>{t('nav.catalog')}</Button>
          }
        />
      ) : (
        <ProductGrid
          products={orderedProducts}
          loading={isLoading}
          skeletonCount={4}
          cols={4}
          brandsById={brandsById}
          priorityCount={4}
          emptyState={
            <EmptyState
              compact
              icon={<Heart className="size-10" aria-hidden="true" strokeWidth={1.75} />}
              title={t('wishlist.emptyTitle')}
              description={t('wishlist.emptyDesc')}
              action={
                <Button nativeButton={false} render={<Link to="/catalog" />}>{t('nav.catalog')}</Button>
              }
            />
          }
        />
      )}
    </div>
  );
}
