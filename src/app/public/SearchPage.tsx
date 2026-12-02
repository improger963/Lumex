import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Search } from 'lucide-react';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { EmptyState } from '../../components/common/EmptyState';
import { ErrorState } from '../../components/common/ErrorState';
import {
  Pagination,
  buildPaginationHref,
} from '../../components/common/Pagination';
import { CatalogToolbar } from '../../components/catalog/CatalogToolbar';
import { ProductGrid } from '../../components/product/ProductGrid';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { useBrands } from '../../hooks/useBrands';
import { useCategories } from '../../hooks/useCategories';
import { useProductFilters } from '../../hooks/useProductFilters';
import { useProducts } from '../../hooks/useProducts';
import { useLumexReducedMotion } from '../../lib/motion';
import { usePageSeo } from '../../lib/seo';
import { getLocalized } from '../../lib/utils';
import type { Brand, Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

export function SearchPage() {
  const { t } = useTranslation();
  const location = useLocation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const prefersReduced = useLumexReducedMotion();

  const { filters, setQuery, setSort, setPage } = useProductFilters();
  const [inputValue, setInputValue] = useState(filters.q);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setInputValue(filters.q);
  }, [filters.q]);

  useEffect(() => {
    if (!filters.q) {
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [filters.q]);

  const trimmedQuery = filters.q.trim();
  const hasQuery = trimmedQuery.length > 0;

  const categoriesQuery = useCategories();
  const brandsQuery = useBrands();
  const productsQuery = useProducts(
    {
      page: filters.page,
      pageSize: 24,
      q: trimmedQuery,
      sort: filters.sort,
    },
    hasQuery,
  );

  const popularCategories = (categoriesQuery.data ?? []).slice(0, 8);
  const brandsById = useMemo(() => {
    const map: Record<string, Brand> = {};
    for (const b of brandsQuery.data ?? []) map[b.id] = b;
    return map;
  }, [brandsQuery.data]);

  usePageSeo({
    title: hasQuery
      ? t('search.seoTitleQuery', { q: trimmedQuery })
      : t('search.seoTitle'),
    description: t('catalog.seoDescription'),
    canonical: null,
    robots: 'noindex,follow',
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setQuery(inputValue);
  };

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage);
    if (typeof window !== 'undefined') {
      window.scrollTo({
        top: 0,
        behavior: prefersReduced ? 'auto' : 'smooth',
      });
    }
  };

  const popularCategoriesSection = (
    <section className="space-y-4">
      <h2 className="text-eyebrow uppercase text-lumex-stone">
        {t('search.popularCategories')}
      </h2>
      <div className="flex flex-wrap gap-2.5">
        {popularCategories.map((cat) => (
          <Link
            key={cat.id}
            to={`/category/${cat.slug}`}
            className="inline-flex h-10 items-center rounded-md border border-lumex-mist bg-white px-4 text-small font-medium text-lumex-graphite shadow-soft transition-colors hover:border-lumex-silver hover:bg-lumex-sand/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint"
          >
            {getLocalized(cat.name, lang)}
          </Link>
        ))}
      </div>
    </section>
  );

  return (
    <div className="space-y-8">
      <div className="space-y-3 border-b border-lumex-mist pb-6">
        <Breadcrumbs
          items={[
            { label: t('common.breadcrumbHome'), to: '/' },
            { label: t('search.title') },
          ]}
        />
        <h1 className="font-serif text-3xl font-semibold text-lumex-graphite sm:text-h1">
          {hasQuery
            ? t('search.resultsFor', { q: trimmedQuery })
            : t('search.title')}
        </h1>
      </div>

      <form
        onSubmit={handleSubmit}
        className="flex max-w-2xl flex-col gap-3 sm:flex-row"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-lumex-stone" />
          <Input
            ref={inputRef}
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder={t('search.placeholder')}
            aria-label={t('nav.searchButton')}
            className="h-11 pl-10"
          />
        </div>
        <Button type="submit" variant="obsidian" size="lg" className="shrink-0">
          {t('nav.searchButton')}
        </Button>
      </form>

      {!hasQuery ? (
        popularCategoriesSection
      ) : (
        <div className="space-y-6">
          <CatalogToolbar
            total={productsQuery.data?.total ?? 0}
            sort={filters.sort}
            onSortChange={setSort}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            showFilterButton={false}
          />

          {productsQuery.isError ? (
            <ErrorState onRetry={() => void productsQuery.refetch()} />
          ) : (
            <ProductGrid
              products={productsQuery.data?.items ?? []}
              loading={productsQuery.isLoading}
              skeletonCount={12}
              cols={4}
              viewMode={viewMode}
              brandsById={brandsById}
              staggerKey={`${trimmedQuery}-${filters.page}-${filters.sort}`}
              emptyState={
                <div className="space-y-8">
                  <EmptyState
                    title={t('search.empty.title')}
                    description={t('search.empty.tryOther')}
                  />
                  {popularCategoriesSection}
                </div>
              }
            />
          )}

          {!productsQuery.isError && (
            <Pagination
              page={filters.page}
              totalPages={productsQuery.data?.totalPages ?? 1}
              onPageChange={handlePageChange}
              getPageHref={(p) =>
                buildPaginationHref(location.pathname, location.search, p)
              }
            />
          )}
        </div>
      )}
    </div>
  );
}
