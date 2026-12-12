import { useCallback, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from 'lucide-react';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { ErrorState } from '../../components/common/ErrorState';
import { StaggerItem, StaggerList } from '../../components/common/StaggerList';
import { CatalogBrowser } from '../../components/catalog/CatalogBrowser';
import { Skeleton } from '../../components/ui/skeleton';
import { useBrands } from '../../hooks/useBrands';
import {
  buildBrandJsonLd,
  buildBreadcrumbJsonLd,
  buildItemListJsonLd,
  resolveCanonicalUrl,
  usePageSeo,
} from '../../lib/seo';
import { buildCanonicalUrl, hasSeoFilterParams } from '../../lib/seoConfig';
import { getLocalized } from '../../lib/utils';
import type { Locale, PublicProduct } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { NotFoundPage } from './NotFoundPage';

export function BrandPage() {
  const { t } = useTranslation();
  const { slug } = useParams();
  const location = useLocation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const brandsQuery = useBrands();
  const [total, setTotal] = useState<number | undefined>();
  const [seoMeta, setSeoMeta] = useState<{
    products: PublicProduct[];
    page: number;
    activeFilterCount: number;
  }>({ products: [], page: 1, activeFilterCount: 0 });

  const handleSeoDataChange = useCallback(
    (meta: { products: PublicProduct[]; page: number; activeFilterCount: number }) => {
      setSeoMeta(meta);
    },
    [],
  );

  const brands = brandsQuery.data ?? [];
  const brand = slug ? brands.find((b) => b.slug === slug) : undefined;

  const canonical = !slug
    ? resolveCanonicalUrl('/brands', lang)
    : brand
      ? resolveCanonicalUrl(`/brand/${brand.slug}`, lang)
      : null;
  const hasFilters =
    seoMeta.activeFilterCount > 0 || hasSeoFilterParams(location.search);
  const homeUrl = buildCanonicalUrl('/', '', lang);
  const brandsUrl = buildCanonicalUrl('/brands', '', lang);

  const jsonLd = useMemo(() => {
    if (!canonical) return undefined;
    if (!slug) {
      return [
        buildBreadcrumbJsonLd([
          { name: t('common.breadcrumbHome'), url: homeUrl },
          { name: t('nav.brands'), url: canonical },
        ]),
        ...(brands.length > 0
          ? [
              buildItemListJsonLd(
                brands.map((b, idx) => ({
                  position: idx + 1,
                  name: b.name,
                  url: buildCanonicalUrl(`/brand/${b.slug}`, '', lang),
                })),
              ),
            ]
          : []),
      ];
    }
    if (!brand) return undefined;
    const schemas = [
      buildBreadcrumbJsonLd([
        { name: t('common.breadcrumbHome'), url: homeUrl },
        { name: t('nav.brands'), url: brandsUrl },
        { name: brand.name, url: canonical },
      ]),
      buildBrandJsonLd({
        name: brand.name,
        url: canonical,
        logo: brand.logo,
        description: t('brandPage.seoDescription', { brand: brand.name }),
      }),
    ];
    if (seoMeta.page === 1 && seoMeta.products.length > 0) {
      schemas.push(
        buildItemListJsonLd(
          seoMeta.products.slice(0, 24).map((p, idx) => ({
            position: idx + 1,
            name: getLocalized(p.name, lang),
            url: buildCanonicalUrl(`/product/${p.slug}`, '', lang),
            image: p.images[0],
          })),
        ),
      );
    }
    return schemas;
  }, [
    canonical,
    slug,
    brands,
    brand,
    homeUrl,
    brandsUrl,
    seoMeta.page,
    seoMeta.products,
    lang,
    t,
  ]);

  usePageSeo({
    title: slug
      ? brand
        ? brand.name
        : t('pages.brandTitle')
      : t('nav.brands'),
    description: brand
      ? t('brandPage.seoDescription', { brand: brand.name })
      : t('brandPage.directorySubtitle'),
    canonical,
    robots:
      slug && !brandsQuery.isLoading && !brand
        ? 'noindex,nofollow'
        : slug && hasFilters
          ? 'noindex,follow'
          : 'index,follow',
    jsonLd,
  });

  if (brandsQuery.isError) {
    return <ErrorState onRetry={() => void brandsQuery.refetch()} />;
  }

  // Brands directory (/brands)
  if (!slug) {
    return (
      <div className="space-y-8">
        <div className="space-y-4">
          <Breadcrumbs
            items={[
              { label: t('common.breadcrumbHome'), to: '/' },
              { label: t('nav.brands') },
            ]}
          />
          <section className="rounded-hero border border-border-subtle bg-surface bg-lumex-hero-soft p-6 shadow-1 sm:p-8">
            <div className="space-y-3">
              <p className="text-overline uppercase text-emerald-800">
                {t('nav.brands')}
              </p>
              <h1 className="font-heading text-h2 font-extrabold tracking-tight text-ink sm:text-h1">
                {t('brandPage.directoryTitle')}
              </h1>
              <p className="max-w-2xl text-lead text-ink-muted">
                {t('brandPage.directorySubtitle')}
              </p>
            </div>
          </section>
        </div>

        {brandsQuery.isLoading ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {Array.from({ length: 15 }).map((_, idx) => (
              <Skeleton key={idx} className="h-24 w-full rounded-card" />
            ))}
          </div>
        ) : (
          <StaggerList className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {brands.map((item) => (
              <StaggerItem key={item.id}>
                <Link
                  to={`/brand/${item.slug}`}
                  className="group/brand flex h-24 items-center justify-between gap-3 rounded-card border border-border-subtle bg-surface px-5 shadow-1 transition-[transform,box-shadow,border-color] duration-(--motion-button) hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                >
                  <span className="font-heading text-small font-bold tracking-[0.1em] uppercase text-ink">
                    {item.name}
                  </span>
                  <ArrowRight
                    className="size-4 shrink-0 text-ink-muted transition-transform group-hover/brand:translate-x-0.5 group-hover/brand:text-emerald-800"
                    aria-hidden="true"
                  />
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
    <div className="space-y-4">
      {brandsQuery.isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-9 w-56" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
      ) : brand ? (
        <>
          <Breadcrumbs
            className="mb-3"
            items={[
              { label: t('common.breadcrumbHome'), to: '/' },
              { label: t('nav.brands'), to: '/brands' },
              { label: brand.name },
            ]}
          />

          <section className="space-y-2">
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h1 className="min-w-0 break-words font-heading text-section font-bold text-ink">{brand.name}</h1>
              <p aria-live="polite" className="text-small text-ink-muted tabular-nums">
                {total !== undefined ? t('catalog.resultCount', { count: total }) : null}
              </p>
            </div>
            <p className="max-w-2xl text-small text-ink-muted">{t('brandPage.subtitle', { brand: brand.name })}</p>
          </section>
        </>
      ) : null}

      <CatalogBrowser
        lockedBrandSlug={slug}
        onTotalChange={setTotal}
        onSeoDataChange={handleSeoDataChange}
      />
    </div>
  );
}
