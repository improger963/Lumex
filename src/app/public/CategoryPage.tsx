import { Link, useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { ErrorState } from '../../components/common/ErrorState';
import { CatalogBrowser } from '../../components/catalog/CatalogBrowser';
import { Skeleton } from '../../components/ui/skeleton';
import { useCategories } from '../../hooks/useCategories';
import { usePageSeo } from '../../lib/seo';
import { getLocalized } from '../../lib/utils';
import type { Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { NotFoundPage } from './NotFoundPage';

export function CategoryPage() {
  const { t } = useTranslation();
  const { slug = '' } = useParams();
  const location = useLocation();
  const lang = useUiStore((s) => s.lang) as Locale;

  const categoriesQuery = useCategories();
  const categories = categoriesQuery.data ?? [];
  const category = categories.find((c) => c.slug === slug);
  const subcategories = category
    ? categories.filter((c) => c.parentId === category.id)
    : [];

  const categoryName = category ? getLocalized(category.name, lang) : '';
  const canonical =
    typeof window !== 'undefined'
      ? `${window.location.origin}${location.pathname}${location.search}`
      : undefined;

  usePageSeo({
    title: categoryName
      ? `${categoryName} — LUMEX`
      : `${t('pages.categoryTitle')} — LUMEX`,
    description: categoryName
      ? t('categoryPage.seoDescription', { name: categoryName })
      : t('catalog.seoDescription'),
    canonical,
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
        <div className="space-y-3 rounded-lg border border-lumex-mist bg-lumex-sand p-6 sm:p-8">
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

          <section className="rounded-lg border border-lumex-mist bg-lumex-sand p-6 sm:p-8">
            <h1 className="font-heading text-2xl font-bold text-lumex-graphite sm:text-h1">
              {categoryName}
            </h1>
            <p className="mt-2 max-w-2xl text-body text-lumex-stone">
              {t('categoryPage.subtitle', { name: categoryName })}
            </p>
          </section>

          {subcategories.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-heading text-base font-semibold text-lumex-graphite">
                {t('categoryPage.subcategories')}
              </h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {subcategories.map((sub) => (
                  <Link
                    key={sub.id}
                    to={`/category/${sub.slug}`}
                    className="rounded-md border border-lumex-mist bg-white px-4 py-3 text-small font-medium text-lumex-graphite shadow-soft transition-colors hover:border-lumex-amber hover:bg-lumex-amber-soft/40"
                  >
                    {getLocalized(sub.name, lang)}
                  </Link>
                ))}
              </div>
            </section>
          )}
        </>
      ) : null}

      <CatalogBrowser lockedCategorySlug={slug} />
    </div>
  );
}
