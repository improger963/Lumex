import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { useBrands } from '../../hooks/useBrands';
import { useCategories } from '../../hooks/useCategories';
import { useCatalogFacets } from '../../hooks/useCatalogFacets';
import { useProductFilters } from '../../hooks/useProductFilters';
import { useProducts } from '../../hooks/useProducts';
import { useLumexReducedMotion } from '../../lib/motion';
import { getLocalized } from '../../lib/utils';
import type { Brand, Category, Locale, PublicProduct } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { EmptyState } from '../common/EmptyState';
import { ErrorState } from '../common/ErrorState';
import { Pagination, buildPaginationHref } from '../common/Pagination';
import { ProductGrid } from '../product/ProductGrid';
import { Button } from '../ui/button';
import { Skeleton } from '../ui/skeleton';
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '../ui/sheet';
import { ActiveFilterChips } from './ActiveFilterChips';
import { CatalogToolbar } from './CatalogToolbar';
import {
  FilterSidebar,
  type SpecFacetGroup,
} from './FilterSidebar';

type CatalogBrowserProps = {
  lockedCategorySlug?: string;
  lockedBrandSlug?: string;
  onTotalChange?: (total: number | undefined) => void;
  onSeoDataChange?: (meta: {
    products: PublicProduct[];
    page: number;
    activeFilterCount: number;
  }) => void;
};

export function CatalogBrowser({
  lockedCategorySlug,
  lockedBrandSlug,
  onTotalChange,
  onSeoDataChange,
}: CatalogBrowserProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const prefersReduced = useLumexReducedMotion();
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const mobileFilterTriggerRef = useRef<HTMLButtonElement | null>(null);

  const categoriesQuery = useCategories();
  const brandsQuery = useBrands();

  const categories = categoriesQuery.data ?? [];
  const brands = brandsQuery.data ?? [];

  const categoriesBySlug = useMemo(() => {
    const map: Record<string, Category> = {};
    for (const c of categories) map[c.slug] = c;
    return map;
  }, [categories]);

  const brandsBySlug = useMemo(() => {
    const map: Record<string, Brand> = {};
    for (const b of brands) map[b.slug] = b;
    return map;
  }, [brands]);

  const brandsById = useMemo(() => {
    const map: Record<string, Brand> = {};
    for (const b of brands) map[b.id] = b;
    return map;
  }, [brands]);

  const {
    filters,
    activeFilterCount,
    toggleCategory,
    toggleBrand,
    toggleSpecKey,
    setPriceRange,
    setInStock,
    setDiscounted,
    setSort,
    setPage,
    setPageSize,
    removeFilter,
    clearAll,
  } = useProductFilters({ lockedCategorySlug, lockedBrandSlug });

  const resolvedCategoryIds = useMemo(() => {
    if (filters.categories.length === 0) return undefined;
    if (categories.length === 0) return undefined;
    const selectedIds = new Set(
      filters.categories
        .map((slug) => categoriesBySlug[slug]?.id)
        .filter((id): id is string => Boolean(id)),
    );
    if (selectedIds.size === 0) return ['__unmatched_category__'];
    const expanded = new Set<string>(selectedIds);
    for (const cat of categories) {
      if (cat.parentId && selectedIds.has(cat.parentId)) {
        expanded.add(cat.id);
      }
    }
    return Array.from(expanded);
  }, [filters.categories, categories, categoriesBySlug]);

  const resolvedBrandIds = useMemo(() => {
    if (filters.brands.length === 0) return undefined;
    if (brands.length === 0) return undefined;
    const ids = filters.brands
      .map((slug) => brandsBySlug[slug]?.id)
      .filter((id): id is string => Boolean(id));
    return ids.length > 0 ? ids : ['__unmatched_brand__'];
  }, [filters.brands, brands.length, brandsBySlug]);

  const waitingForLockedLookup =
    (Boolean(lockedCategorySlug) && categoriesQuery.isLoading) ||
    (Boolean(lockedBrandSlug) && brandsQuery.isLoading);

  const productsQuery = useProducts({
    page: filters.page,
    pageSize: filters.pageSize,
    q: filters.q.trim() || undefined,
    categoryIds: resolvedCategoryIds,
    brandIds: resolvedBrandIds,
    specKeys: filters.specKeys.length > 0 ? filters.specKeys : undefined,
    minPrice: filters.minPrice,
    maxPrice: filters.maxPrice,
    inStock: filters.inStock || undefined,
    discounted: filters.discounted || undefined,
    sort: filters.sort,
  });

  // Facet badges come from the server's aggregate snapshot (audit F32) instead
  // of walking the whole catalog client-side. Two scopes mirror the old pools:
  // the counts pool is narrowed only by a locked category/brand (keeping its
  // badges global on a normal catalog page), while the spec pool additionally
  // carries the user's selection. Identical scopes dedupe to one request, and
  // server domain events still invalidate the snapshot the moment anything moves.
  const countsScope = useMemo(
    () =>
      lockedCategorySlug || lockedBrandSlug
        ? { categoryIds: resolvedCategoryIds, brandIds: resolvedBrandIds }
        : {},
    [lockedCategorySlug, lockedBrandSlug, resolvedCategoryIds, resolvedBrandIds],
  );
  const specScope = useMemo(
    () => ({ categoryIds: resolvedCategoryIds, brandIds: resolvedBrandIds }),
    [resolvedCategoryIds, resolvedBrandIds],
  );

  const countsFacetsQuery = useCatalogFacets(countsScope);
  const specFacetsQuery = useCatalogFacets(specScope);

  const {
    categoryCounts,
    brandCounts,
    inStockCount,
    specGroups,
    specLabelsByKey,
    priceCeiling,
  } = useMemo(() => {
    const catCounts: Record<string, number> = {
      ...(countsFacetsQuery.data?.categoryCounts ?? {}),
    };
    for (const cat of categories) {
      if (cat.parentId) {
        catCounts[cat.parentId] = (catCounts[cat.parentId] ?? 0) + (catCounts[cat.id] ?? 0);
      }
    }

    const brCounts: Record<string, number> = {};
    for (const b of countsFacetsQuery.data?.brands ?? []) {
      brCounts[b.id] = b.count;
    }

    const labelsByKey: Record<string, string> = {};
    const groups: SpecFacetGroup[] = (specFacetsQuery.data?.attributes ?? [])
      .map((attr) => {
        const keyLabel = getLocalized(attr.label, lang);
        // Every option gets a chip label, including ones the current selection
        // narrowed away, so a zero-result chip still renders its text.
        for (const o of attr.options) {
          labelsByKey[o.specKey] = `${keyLabel}: ${getLocalized(o.label, lang)}`;
        }
        return {
          groupLabel: keyLabel,
          options: attr.options
            .filter((o) => o.count > 0)
            .map((o) => ({
              specKey: o.specKey,
              keyLabel,
              valueLabel: getLocalized(o.label, lang),
              count: o.count,
            }))
            .sort((a, b) => b.count - a.count)
            .slice(0, 6),
        };
      })
      .filter((g) => g.options.length >= 2)
      .slice(0, 4);

    return {
      categoryCounts: catCounts,
      brandCounts: brCounts,
      inStockCount: countsFacetsQuery.data?.inStockCount ?? 0,
      specGroups: groups,
      specLabelsByKey: labelsByKey,
      priceCeiling: countsFacetsQuery.data?.priceRange?.max ?? 0,
    };
  }, [countsFacetsQuery.data, specFacetsQuery.data, categories, lang]);

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage);
    if (typeof window !== 'undefined') {
      window.scrollTo({
        top: 0,
        behavior: prefersReduced ? 'auto' : 'smooth',
      });
    }
  };

  const data = productsQuery.data;
  const products = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 1;
  const isInitialLoading = waitingForLockedLookup || productsQuery.isLoading;

  useEffect(() => {
    onSeoDataChange?.({
      products,
      page: filters.page,
      activeFilterCount,
    });
  }, [onSeoDataChange, products, filters.page, activeFilterCount]);

  useEffect(() => {
    onTotalChange?.(
      productsQuery.isError || isInitialLoading || productsQuery.isPlaceholderData
        ? undefined
        : data?.total,
    );
  }, [onTotalChange, data?.total, productsQuery.isError, isInitialLoading, productsQuery.isPlaceholderData]);

  const filtersLoading =
    categoriesQuery.isLoading ||
    brandsQuery.isLoading ||
    countsFacetsQuery.isLoading ||
    specFacetsQuery.isLoading;

  const renderSidebar = (showHeader = true) => (
    <FilterSidebar
      showHeader={showHeader}
      filters={filters}
      categories={categories}
      brands={brands}
      categoryCounts={categoryCounts}
      brandCounts={brandCounts}
      inStockCount={inStockCount}
      specGroups={specGroups}
      lockedCategorySlug={lockedCategorySlug}
      lockedBrandSlug={lockedBrandSlug}
      onToggleCategory={toggleCategory}
      onToggleBrand={toggleBrand}
      onToggleSpecKey={toggleSpecKey}
      onPriceChange={setPriceRange}
      onInStockChange={setInStock}
      onDiscountedChange={setDiscounted}
      onClearAll={clearAll}
      activeFilterCount={activeFilterCount}
      priceCeiling={priceCeiling}
    />
  );

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <aside className="hidden w-60 shrink-0 rounded-card border border-border-subtle bg-surface p-4 lg:sticky lg:top-[calc(var(--lumex-header-offset,96px)+0.5rem)] lg:block lg:max-h-[calc(100dvh-var(--lumex-header-offset,96px)-1.5rem)] lg:overflow-y-auto lg:overscroll-contain xl:w-64">
        {filtersLoading ? (
          <div role="status" aria-label={t('common.loading')} className="space-y-3">
            {Array.from({ length: 12 }, (_, index) => (
              <Skeleton key={index} className="h-9 rounded-control" />
            ))}
          </div>
        ) : renderSidebar()}
      </aside>

      <div className="min-w-0 flex-1 space-y-4" aria-busy={productsQuery.isFetching}>
        <CatalogToolbar
          total={total}
          loading={isInitialLoading || productsQuery.isPlaceholderData}
          showResultCount={!onTotalChange}
          sort={filters.sort}
          onSortChange={setSort}
          pageSize={filters.pageSize}
          onPageSizeChange={setPageSize}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          onOpenMobileFilters={() => setMobileFiltersOpen(true)}
          filterTriggerRef={mobileFilterTriggerRef}
          activeFilterCount={activeFilterCount}
        />

        <ActiveFilterChips
          filters={filters}
          categoriesBySlug={categoriesBySlug}
          brandsBySlug={brandsBySlug}
          specLabelsByKey={specLabelsByKey}
          lockedCategorySlug={lockedCategorySlug}
          lockedBrandSlug={lockedBrandSlug}
          onRemove={removeFilter}
          onClearAll={clearAll}
        />

        {productsQuery.isError ? (
          <ErrorState error={productsQuery.error} onRetry={() => void productsQuery.refetch()} />
        ) : (
          <ProductGrid
            products={products}
            loading={isInitialLoading}
            isFetching={productsQuery.isFetching && !isInitialLoading}
            isPlaceholderData={productsQuery.isPlaceholderData}
            skeletonCount={12}
            cols="catalog"
            viewMode={viewMode}
            brandsById={brandsById}
            priorityCount={4}
            emptyState={
              <EmptyState
                title={t('catalog.empty.title')}
                description={t('catalog.empty.description')}
                action={
                  <Button type="button" onClick={clearAll}>
                    {t('catalog.empty.clearFilters')}
                  </Button>
                }
              />
            }
          />
        )}

        {!productsQuery.isError && (
          <Pagination
            page={filters.page}
            totalPages={totalPages}
            onPageChange={handlePageChange}
            getPageHref={(p) =>
              buildPaginationHref(location.pathname, location.search, p)
            }
          />
        )}
      </div>

      <Sheet open={mobileFiltersOpen} onOpenChange={setMobileFiltersOpen}>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          finalFocus={mobileFilterTriggerRef}
          className="data-[side=bottom]:h-[92dvh]"
        >
          <SheetHeader className="flex-row items-center justify-between gap-3 py-3">
            <SheetTitle>
              {t('catalog.filters.title')}{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </SheetTitle>
            <SheetClose aria-label={t('common.close')} className="inline-flex size-11 shrink-0 items-center justify-center rounded-control text-ink-muted hover:bg-surface-muted">
              <X className="size-5" aria-hidden="true" />
            </SheetClose>
          </SheetHeader>
          <SheetBody className="pb-5">
            {renderSidebar(false)}
          </SheetBody>
          <SheetFooter className="flex-row flex-wrap items-center gap-3 bg-surface">
            {activeFilterCount > 0 && (
              <Button
                type="button"
                variant="outline"
                onClick={clearAll}
                className="h-12 shrink-0"
              >
                {t('catalog.clearAll')}
              </Button>
            )}
            <Button
              type="button"
              onClick={() => setMobileFiltersOpen(false)}
              className="h-12 min-w-0 flex-1 whitespace-normal text-center"
            >
              {productsQuery.isFetching ? t('common.loading') : productsQuery.isError ? t('common.close') : t('catalog.applyFiltersCount', { count: total })}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  );
}
