import { Link, useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from 'lucide-react';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { ErrorState } from '../../components/common/ErrorState';
import { StaggerItem, StaggerList } from '../../components/common/StaggerList';
import { CatalogBrowser } from '../../components/catalog/CatalogBrowser';
import { Skeleton } from '../../components/ui/skeleton';
import { useBrands } from '../../hooks/useBrands';
import { usePageSeo } from '../../lib/seo';
import { NotFoundPage } from './NotFoundPage';

export function BrandPage() {
  const { t } = useTranslation();
  const { slug } = useParams();
  const location = useLocation();
  const brandsQuery = useBrands();

  const brands = brandsQuery.data ?? [];
  const brand = slug ? brands.find((b) => b.slug === slug) : undefined;

  const canonical =
    typeof window !== 'undefined'
      ? `${window.location.origin}${location.pathname}${location.search}`
      : undefined;

  usePageSeo({
    title: slug
      ? brand
        ? `${brand.name} — LUMEX`
        : `${t('pages.brandTitle')} — LUMEX`
      : `${t('nav.brands')} — LUMEX`,
    description: brand
      ? t('brandPage.seoDescription', { brand: brand.name })
      : t('brandPage.directorySubtitle'),
    canonical,
  });

  if (brandsQuery.isError) {
    return <ErrorState onRetry={() => void brandsQuery.refetch()} />;
  }

  // Brands directory (/brands)
  if (!slug) {
    return (
      <div className="space-y-8">
        <div>
          <Breadcrumbs
            items={[
              { label: t('common.breadcrumbHome'), to: '/' },
              { label: t('nav.brands') },
            ]}
          />
          <section className="rounded-lg border border-lumex-mist bg-lumex-sand p-6 sm:p-8">
            <h1 className="font-heading text-2xl font-bold text-lumex-graphite sm:text-h1">
              {t('brandPage.directoryTitle')}
            </h1>
            <p className="mt-2 max-w-2xl text-body text-lumex-stone">
              {t('brandPage.directorySubtitle')}
            </p>
          </section>
        </div>

        {brandsQuery.isLoading ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {Array.from({ length: 15 }).map((_, idx) => (
              <Skeleton key={idx} className="h-24 w-full rounded-lg" />
            ))}
          </div>
        ) : (
          <StaggerList className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {brands.map((item) => (
              <StaggerItem key={item.id}>
                <Link
                  to={`/brand/${item.slug}`}
                  className="group/brand flex h-24 items-center justify-between gap-3 rounded-lg border border-lumex-mist bg-white px-5 shadow-card transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-lumex-amber hover:shadow-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-amber motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                >
                  <span className="font-heading text-base font-bold tracking-tight text-lumex-graphite">
                    {item.name}
                  </span>
                  <ArrowRight className="size-4 shrink-0 text-lumex-stone transition-transform group-hover/brand:translate-x-0.5 group-hover/brand:text-lumex-amber-hover" />
                </Link>
              </StaggerItem>
            ))}
          </StaggerList>
        )}
      </div>
    );
  }

  if (!brandsQuery.isLoading && !brand) {
    return <NotFoundPage />;
  }

  return (
    <div className="space-y-6">
      {brandsQuery.isLoading ? (
        <div className="space-y-3 rounded-lg border border-lumex-mist bg-lumex-sand p-6 sm:p-8">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-9 w-56" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
      ) : brand ? (
        <>
          <Breadcrumbs
            items={[
              { label: t('common.breadcrumbHome'), to: '/' },
              { label: t('nav.brands'), to: '/brands' },
              { label: brand.name },
            ]}
          />

          <section className="rounded-lg border border-lumex-mist bg-lumex-sand p-6 sm:p-8">
            <h1 className="font-heading text-2xl font-bold text-lumex-graphite sm:text-h1">
              {brand.name}
            </h1>
            <p className="mt-2 max-w-2xl text-body text-lumex-stone">
              {t('brandPage.subtitle', { brand: brand.name })}
            </p>
          </section>
        </>
      ) : null}

      <CatalogBrowser lockedBrandSlug={slug} />
    </div>
  );
}
