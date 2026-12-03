import { useCallback, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { ErrorState } from '../../components/common/ErrorState';
import { CatalogBrowser } from '../../components/catalog/CatalogBrowser';
import { Skeleton } from '../../components/ui/skeleton';
import { useCategories } from '../../hooks/useCategories';
import {
  buildBreadcrumbJsonLd,
  buildItemListJsonLd,
  usePageSeo,
} from '../../lib/seo';
import { getLocalized } from '../../lib/utils';
import type { Locale, PublicProduct } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { NotFoundPage } from './NotFoundPage';

export function CategoryPage() {
  const { t } = useTranslation();
  const { slug = '' } = useParams();
  const location = useLocation();
  const lang = useUiStore((s) => s.lang) as Locale;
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

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://lumex.am';
  const canonical = category ? `${origin}/category/${category.slug}` : null;
  const hasFilters = seoMeta.activeFilterCount > 0 || Boolean(location.search);

  const jsonLd = useMemo(() => {
    if (!category || !canonical) return undefined;
    const schemas = [
      buildBreadcrumbJsonLd([
        { name: t('common.breadcrumbHome'), url: `${origin}/` },
        { name: t('nav.catalog'), url: `${origin}/catalog` },
        { name: categoryName, url: canonical },
      ]),
    ];
    if (seoMeta.page === 1 && seoMeta.products.length > 0) {
      schemas.push(
        buildItemListJsonLd(
          seoMeta.products.slice(0, 24).map((p, idx) => ({
            position: idx + 1,
            name: getLocalized(p.name, lang),
            url: `${origin}/product/${p.slug}`,
            image: p.images[0],
          })),
        ),
      );
    }
    return schemas;
  }, [category, canonical, categoryName, origin, seoMeta.page, seoMeta.products, lang, t]);

  usePageSeo({
    title: categoryName
      ? `${categoryName} — LUMEX`
      : `${t('pages.categoryTitle')} — LUMEX`,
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
    <div className="space-y-6">
      {categoriesQuery.isLoading ? (
        <div className="space-y-3 rounded-hero border border-border-subtle bg-surface p-6 sm:p-8">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-9 w-72" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </div>
      ) : category ? (
        <>
          <Breadcrumbs
            items={[
              { label: t('common.breadcrumbHome'), to: '/' },
              { label: t('nav.catalog'), to: '/catalog' },
              { label: categoryName },
            ]}
          />

          <section className="relative overflow-hidden rounded-hero border border-border-subtle bg-surface bg-lumex-hero-soft p-6 shadow-1 sm:p-8">
            <div className="space-y-2.5">
              <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-overline font-semibold uppercase text-emerald-800">
                {t('nav.catalog')}
              </span>
              <h1 className="font-heading text-h2 font-extrabold tracking-tight text-ink sm:text-h1">
                {categoryName}
              </h1>
              <p className="max-w-2xl text-lead text-ink-muted">
                {categoryDescription}
              </p>
            </div>
          </section>

          {subcategories.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-overline uppercase text-ink-muted">
                {t('categoryPage.subcategories')}
              </h2>
              <div className="flex flex-wrap gap-2.5">
                {subcategories.map((sub) => (
                  <Link
                    key={sub.id}
                    to={`/category/${sub.slug}`}
                    className="inline-flex items-center rounded-full border border-border-subtle bg-surface px-4 py-2 text-small font-medium text-ink shadow-1 transition-all duration-150 hover:-translate-y-0.5 hover:border-emerald-300 hover:bg-emerald-50/50 hover:text-emerald-800 hover:shadow-2"
                  >
                    {getLocalized(sub.name, lang)}
                  </Link>
                ))}
              </div>
            </section>
          )}
        </>
      ) : null}

      <CatalogBrowser
        lockedCategorySlug={slug}
        onSeoDataChange={handleSeoDataChange}
      />
    </div>
  );
}
