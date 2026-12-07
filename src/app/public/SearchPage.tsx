import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Clock, Search, X } from 'lucide-react';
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
      deliverySpeed: filters.deliverySpeed,
      deliveryRegion: filters.region,
      pickupToday: filters.pickupToday || undefined,
      freeShipping: filters.freeShipping || undefined,
      onOrder: filters.onOrder || undefined,
      inStock: filters.inStock || undefined,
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
        <div className="flex max-w-2xl items-center justify-between">
          <h2 className="text-overline uppercase text-ink-muted">
            {t('searchExtra.recentSearches')}
          </h2>
          <button
            type="button"
            onClick={clearRecentSearches}
            className="min-h-11 px-2 text-caption font-medium text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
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
              className="inline-flex min-h-11 items-center gap-2 rounded-control border border-border-subtle bg-surface px-4 text-small font-medium text-ink shadow-1 transition-colors hover:border-emerald-300 hover:bg-emerald-50/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 sm:min-h-11"
            >
              <Clock className="size-4 text-ink-muted" />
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
      <div className="flex flex-wrap gap-3">
        {popularCategories.map((cat) => (
          <Link
            key={cat.id}
            to={`/category/${cat.slug}`}
            className="inline-flex min-h-11 items-center rounded-control border border-border-subtle bg-surface px-4 text-small font-medium text-ink shadow-1 transition-colors hover:border-emerald-300 hover:bg-emerald-50/50 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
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
    <div className="space-y-5">
      <div className="space-y-3">
        <Breadcrumbs
          items={[
            { label: t('common.breadcrumbHome'), to: '/' },
            { label: t('search.title') },
          ]}
        />
        <h1 className="break-words font-heading text-section font-bold text-ink">
          {hasQuery
            ? t('search.resultsFor', { q: trimmedQuery })
            : t('search.title')}
        </h1>
      </div>

      <form
        onSubmit={handleSubmit}
        role="search"
        className="flex max-w-2xl items-start gap-2"
      >
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" />
          <Input
            ref={inputRef}
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder={t('search.placeholder')}
            aria-label={t('nav.searchButton')}
            className="h-11 pl-10 pr-12 text-base md:text-base"
          />
          {inputValue && (
            <button
              type="button"
              onClick={() => {
                setInputValue('');
                inputRef.current?.focus({ preventScroll: true });
              }}
              aria-label={t('searchExtra.clearQuery')}
              className="absolute inset-y-0 right-0 flex size-11 items-center justify-center rounded-control text-ink-muted hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>
        <Button type="submit" className="h-11 shrink-0">
          {t('nav.searchButton')}
        </Button>
      </form>

      {!hasQuery ? (
        <div className="space-y-8">
          {recentSearchesSection}
          {popularCategoriesSection}
        </div>
      ) : (
        <div className="space-y-4">
          <CatalogToolbar
            total={productsQuery.data?.total ?? 0}
            loading={productsQuery.isLoading || productsQuery.isPlaceholderData}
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
              priorityCount={4}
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
                            className="inline-flex min-h-11 items-center rounded-control border border-emerald-200 bg-emerald-50 px-4 text-small font-medium text-emerald-800 hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 sm:min-h-11"
                          >
                            {getLocalized(cat.name, lang)}
                          </Link>
                        ))}
                        {fallbackSuggestions.brands.map((b) => (
                          <Link
                            key={b.id}
                            to={`/brand/${b.slug}`}
                            className="inline-flex min-h-11 items-center rounded-control border border-border-strong bg-surface-muted px-4 text-small font-semibold uppercase text-ink hover:border-emerald-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 sm:min-h-11"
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
