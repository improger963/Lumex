import { useCallback, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CmsBannerSlot } from '../../components/common/CmsBannerSlot';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { ErrorState } from '../../components/common/ErrorState';
import { CatalogBrowser } from '../../components/catalog/CatalogBrowser';
import { Skeleton } from '../../components/ui/skeleton';
import { useCategories } from '../../hooks/useCategories';
import {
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

export function CategoryPage() {
  const { t } = useTranslation();
  const { slug = '' } = useParams();
  const location = useLocation();
  const lang = useUiStore((s) => s.lang) as Locale;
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

  const categoriesQuery = useCategories();
  const categories = categoriesQuery.data ?? [];
  const category = categories.find((c) => c.slug === slug);
  const subcategories = category
    ? categories.filter((c) => c.parentId === category.id)
    : [];

  const categoryName = category ? getLocalized(category.name, lang) : '';
  const categoryDescription =
    category?.description && getLocalized(category.description, lang)
      ? getLocalized(category.description, lang)
      : categoryName
        ? t('categoryPage.seoDescription', { name: categoryName })
        : t('catalog.seoDescription');

  const canonical = category
    ? resolveCanonicalUrl(`/category/${category.slug}`, lang)
    : null;
  const hasFilters =
    seoMeta.activeFilterCount > 0 || hasSeoFilterParams(location.search);
  const homeUrl = buildCanonicalUrl('/', '', lang);
  const catalogUrl = buildCanonicalUrl('/catalog', '', lang);

  const jsonLd = useMemo(() => {
    if (!category || !canonical) return undefined;
    const schemas = [
      buildBreadcrumbJsonLd([
        { name: t('common.breadcrumbHome'), url: homeUrl },
        { name: t('nav.catalog'), url: catalogUrl },
        { name: categoryName, url: canonical },
      ]),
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
    category,
    canonical,
    categoryName,
    homeUrl,
    catalogUrl,
    seoMeta.page,
    seoMeta.products,
    lang,
    t,
  ]);

  usePageSeo({
    title: categoryName || t('pages.categoryTitle'),
    description: categoryDescription,
    canonical,
    robots:
      !categoriesQuery.isLoading && !category
        ? 'noindex,nofollow'
        : hasFilters
          ? 'noindex,follow'
          : 'index,follow',
    jsonLd,
  });

  if (categoriesQuery.isError) {
    return <ErrorState onRetry={() => void categoriesQuery.refetch()} />;
  }

  if (!categoriesQuery.isLoading && !category) {
    return <NotFoundPage />;
  }

  return (
    <div className="space-y-4">
      {categoriesQuery.isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-9 w-72" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </div>
      ) : category ? (
        <>
          <Breadcrumbs
            className="mb-3"
            items={[
              { label: t('common.breadcrumbHome'), to: '/' },
              { label: t('nav.catalog'), to: '/catalog' },
              { label: categoryName },
            ]}
          />

          <section className="space-y-2">
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h1 className="min-w-0 break-words font-heading text-section font-bold text-ink">{categoryName}</h1>
              <p aria-live="polite" className="text-small text-ink-muted tabular-nums">
                {total !== undefined ? t('catalog.resultCount', { count: total }) : null}
              </p>
            </div>
            <details className="max-w-3xl text-small text-ink-muted">
              <summary className="w-fit cursor-pointer py-3 font-medium text-lime-700">{t('product.tabs.description')}</summary>
              <p className="whitespace-pre-line break-words pb-2 leading-relaxed">{categoryDescription}</p>
            </details>
          </section>

          {subcategories.length > 0 && (
            <section className="space-y-2">
              <h2 className="sr-only">
                {t('categoryPage.subcategories')}
              </h2>
              <div className="flex flex-wrap gap-2">
                {subcategories.map((sub) => (
                  <Link
                    key={sub.id}
                    to={`/category/${sub.slug}`}
                    className="inline-flex min-h-11 items-center rounded-control border border-border-subtle bg-surface px-4 py-2 text-small font-medium text-ink shadow-1 transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:border-lime-300 hover:bg-lime-50/50 hover:text-lime-700 hover:shadow-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 sm:min-h-11"
                  >
                    {getLocalized(sub.name, lang)}
                  </Link>
                ))}
              </div>
            </section>
          )}
        </>
      ) : null}

      {category && <CmsBannerSlot placement="category" />}
      <CatalogBrowser
        lockedCategorySlug={slug}
        onTotalChange={setTotal}
        onSeoDataChange={handleSeoDataChange}
      />
    </div>
  );
}
