import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Heart } from 'lucide-react';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { EmptyState } from '../../components/common/EmptyState';
import { ErrorState } from '../../components/common/ErrorState';
import { ProductGrid } from '../../components/product/ProductGrid';
import { Button } from '../../components/ui/button';
import { useBrands } from '../../hooks/useBrands';
import { useWishlist } from '../../hooks/useCommerce';
import { useSellables } from '../../hooks/useProducts';
import {
  LUMEX_EASE,
  MOTION_DURATION,
  useLumexReducedMotion,
} from '../../lib/motion';
import { usePageSeo } from '../../lib/seo';
import { catalogKeyFor, normalizeCatalogKey } from '../../lib/utils';
import type { Brand } from '../../services/types';

export function WishlistPage() {
  const { t } = useTranslation();
  const prefersReduced = useLumexReducedMotion();
  const { items: wishlistIds, hydrated } = useWishlist();
  const normalizedWishlistIds = useMemo(
    () => Array.from(new Set(wishlistIds.map(normalizeCatalogKey))),
    [wishlistIds],
  );
  const brandsQuery = useBrands();
  const productsQuery = useSellables(normalizedWishlistIds);

  // User-state page: canonical stays self-referencing but it is never indexed.
  usePageSeo({
    title: t('wishlist.title'),
    description: t('wishlist.emptyDesc'),
    canonical: '/wishlist',
    robots: 'noindex,nofollow',
  });

  const brandsById = useMemo(() => {
    const map: Record<string, Brand> = {};
    for (const b of brandsQuery.data ?? []) map[b.id] = b;
    return map;
  }, [brandsQuery.data]);

  const orderedProducts = useMemo(() => {
    const byKey = new Map((productsQuery.data ?? []).map((p) => [catalogKeyFor(p), p]));
    return normalizedWishlistIds
      .map((id) => byKey.get(id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));
  }, [productsQuery.data, normalizedWishlistIds]);

  const isLoading = !hydrated || (normalizedWishlistIds.length > 0 && productsQuery.isLoading);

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
          <h1 className="font-heading text-h1 font-bold text-ink">{t('wishlist.title')}</h1>
          {hydrated && (
            <p className="text-small text-ink-muted" aria-live="polite">
              {t('wishlist.savedCount', { count: normalizedWishlistIds.length })}
            </p>
          )}
        </div>
        {wishlistIds.length > 0 && (
          <Link to="/catalog" className="inline-flex min-h-11 items-center gap-2 rounded-control text-small font-semibold text-lime-700 hover:text-lime-700">
            {t('nav.catalog')}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        )}
      </header>

      {hydrated && productsQuery.isSuccess && !productsQuery.isPlaceholderData && normalizedWishlistIds.length > orderedProducts.length && (
        <p role="status" className="rounded-control bg-surface-muted px-4 py-3 text-small text-ink-muted">
          {t('catalog.unavailableCount', { count: normalizedWishlistIds.length - orderedProducts.length })}
        </p>
      )}

      <AnimatePresence mode="wait" initial={false}>
        {productsQuery.isError ? (
          <motion.div
            key="error"
            initial={prefersReduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{
              duration: prefersReduced ? 0 : MOTION_DURATION.standard,
              ease: LUMEX_EASE,
            }}
          >
            <ErrorState onRetry={() => void productsQuery.refetch()} />
          </motion.div>
        ) : normalizedWishlistIds.length === 0 && hydrated ? (
          <motion.div
            key="empty"
            initial={prefersReduced ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{
              duration: prefersReduced ? 0 : MOTION_DURATION.standard,
              ease: LUMEX_EASE,
            }}
          >
            <EmptyState
              compact
              icon={<Heart className="size-10" aria-hidden="true" strokeWidth={1.75} />}
              title={t('wishlist.emptyTitle')}
              description={t('wishlist.emptyDesc')}
              action={
                <Button nativeButton={false} render={<Link to="/catalog" />}>{t('nav.catalog')}</Button>
              }
            />
          </motion.div>
        ) : (
          <motion.div
            key="grid"
            initial={prefersReduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{
              duration: prefersReduced ? 0 : MOTION_DURATION.micro,
              ease: LUMEX_EASE,
            }}
          >
            <ProductGrid
              products={orderedProducts}
              loading={isLoading}
              isFetching={productsQuery.isFetching && !isLoading}
              isPlaceholderData={productsQuery.isPlaceholderData}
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
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
