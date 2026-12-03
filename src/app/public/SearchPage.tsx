import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Clock, Search } from 'lucide-react';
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
import { useSearchSuggestions } from '../../hooks/useCommerce';
import { useProductFilters } from '../../hooks/useProductFilters';
import { useProducts } from '../../hooks/useProducts';
import { useLumexReducedMotion } from '../../lib/motion';
import { usePageSeo } from '../../lib/seo';
import { getLocalized } from '../../lib/utils';
import type { Brand, Locale } from '../../services/types';
import { useRecentSearchesStore } from '../../store/recentSearchesStore';
import { useUiStore } from '../../store/uiStore';

export function SearchPage() {
  const { t } = useTranslation();
  const location = useLocation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const prefersReduced = useLumexReducedMotion();

  const {
    filters,
    searchParams,
    setQuery,
    setSort,
    setPage,
    setPageSize,
  } = useProductFilters();
  const [inputValue, setInputValue] = useState(filters.q);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const inputRef = useRef<HTMLInputElement | null>(null);

  const recentSearches = useRecentSearchesStore((s) => s.queries);
  const pushRecentSearch = useRecentSearchesStore((s) => s.push);
  const clearRecentSearches = useRecentSearchesStore((s) => s.clear);

  useEffect(() => {
    setInputValue(filters.q);
  }, [filters.q]);

  useEffect(() => {
    if (!filters.q) {
      inputRef.current?.focus({ preventScroll: true });
    } else if (filters.q.trim().length >= 2) {
      pushRecentSearch(filters.q);
    }
  }, [filters.q, pushRecentSearch]);

  const trimmedQuery = filters.q.trim();
  const hasQuery = trimmedQuery.length > 0;
  const effectiveSort =
    hasQuery && !searchParams.get('sort') ? 'relevance' : filters.sort;

  const categoriesQuery = useCategories();
  const brandsQuery = useBrands();
  const productsQuery = useProducts(
    {
      page: filters.page,
      pageSize: filters.pageSize,
      q: trimmedQuery,
      sort: effectiveSort,
    },
    hasQuery,
  );
  const suggestionsQuery = useSearchSuggestions(trimmedQuery);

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
    if (inputValue.trim().length >= 2) {
      pushRecentSearch(inputValue);
    }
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

  const recentSearchesSection =
    recentSearches.length > 0 ? (
      <section className="space-y-3">
        <div className="flex items-center justify-between max-w-2xl">
          <h2 className="text-overline uppercase text-ink-muted">
            {t('searchExtra.recentSearches')}
          </h2>
          <button
            type="button"
            onClick={clearRecentSearches}
            className="text-caption font-medium text-ink-muted hover:text-ink"
          >
            {t('searchExtra.clearRecent')}
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {recentSearches.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => {
                setInputValue(q);
                setQuery(q);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xs border border-alabaster-200 bg-alabaster-50 px-3 text-small font-medium text-ink shadow-1 transition-colors hover:border-emerald-600/45 hover:bg-alabaster-100"
            >
              <Clock className="size-3.5 text-ink-muted" />
              <span>{q}</span>
            </button>
          ))}
        </div>
      </section>
    ) : null;

  const popularCategoriesSection = (
    <section className="space-y-4">
      <h2 className="text-overline uppercase text-ink-muted">
        {t('search.popularCategories')}
      </h2>
      <div className="flex flex-wrap gap-2.5">
        {popularCategories.map((cat) => (
          <Link
            key={cat.id}
            to={`/category/${cat.slug}`}
            className="inline-flex h-10 items-center rounded-xs border border-alabaster-200 bg-alabaster-50 px-4 text-small font-medium text-ink shadow-1 transition-colors hover:border-emerald-600/45 hover:bg-alabaster-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            {getLocalized(cat.name, lang)}
          </Link>
        ))}
      </div>
    </section>
  );

  const fallbackSuggestions = suggestionsQuery.data;
  const hasFallbackSuggestions =
    fallbackSuggestions &&
    (fallbackSuggestions.categories.length > 0 ||
      fallbackSuggestions.brands.length > 0);

  return (
    <div className="space-y-8">
      <div className="space-y-3 border-b border-alabaster-200 pb-6">
        <Breadcrumbs
          items={[
            { label: t('common.breadcrumbHome'), to: '/' },
            { label: t('search.title') },
          ]}
        />
        <h1 className="font-serif text-3xl font-medium text-ink sm:text-h1">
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
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-muted" />
          <Input
            ref={inputRef}
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder={t('search.placeholder')}
            aria-label={t('nav.searchButton')}
            className="pl-10"
          />
        </div>
        <Button type="submit" size="lg" className="shrink-0">
          {t('nav.searchButton')}
        </Button>
      </form>

      {!hasQuery ? (
        <div className="space-y-8">
          {recentSearchesSection}
          {popularCategoriesSection}
        </div>
      ) : (
        <div className="space-y-6">
          <CatalogToolbar
            total={productsQuery.data?.total ?? 0}
            sort={effectiveSort}
            onSortChange={setSort}
            pageSize={filters.pageSize}
            onPageSizeChange={setPageSize}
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
              staggerKey={`${trimmedQuery}-${filters.page}-${filters.pageSize}-${effectiveSort}`}
              emptyState={
                <div className="space-y-8">
                  <EmptyState
                    title={t('search.empty.title')}
                    description={t('search.empty.tryOther')}
                  />
                  {hasFallbackSuggestions && (
                    <section className="space-y-3">
                      <h2 className="text-overline uppercase text-ink-muted">
                        {t('searchExtra.didYouMean')}
                      </h2>
                      <div className="flex flex-wrap gap-2">
                        {fallbackSuggestions.categories.map((cat) => (
                          <Link
                            key={cat.id}
                            to={`/category/${cat.slug}`}
                            className="inline-flex h-9 items-center rounded-xs border border-emerald-600/35 bg-emerald-50 px-3 text-small font-medium text-emerald-700"
                          >
                            {getLocalized(cat.name, lang)}
                          </Link>
                        ))}
                        {fallbackSuggestions.brands.map((b) => (
                          <Link
                            key={b.id}
                            to={`/brand/${b.slug}`}
                            className="inline-flex h-9 items-center rounded-xs border border-alabaster-300 bg-alabaster-100 px-3 font-mono text-small font-semibold uppercase text-ink"
                          >
                            {b.name}
                          </Link>
                        ))}
                      </div>
                    </section>
                  )}
                  {recentSearchesSection}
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
