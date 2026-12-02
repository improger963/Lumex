import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useBrands } from '../../hooks/useBrands';
import { useCategories } from '../../hooks/useCategories';
import { useProductFilters } from '../../hooks/useProductFilters';
import { useProducts } from '../../hooks/useProducts';
import { useLumexReducedMotion } from '../../lib/motion';
import type { Brand, Category, PublicProduct } from '../../services/types';
import { EmptyState } from '../common/EmptyState';
import { ErrorState } from '../common/ErrorState';
import { Pagination, buildPaginationHref } from '../common/Pagination';
import { ProductGrid } from '../product/ProductGrid';
import { Button } from '../ui/button';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '../ui/sheet';
import { ActiveFilterChips } from './ActiveFilterChips';
import { CatalogToolbar } from './CatalogToolbar';
import { FilterSidebar } from './FilterSidebar';

type CatalogBrowserProps = {
  lockedCategorySlug?: string;
  lockedBrandSlug?: string;
  onSeoDataChange?: (meta: {
    products: PublicProduct[];
    page: number;
    activeFilterCount: number;
  }) => void;
};

export function CatalogBrowser({
  lockedCategorySlug,
  lockedBrandSlug,
  onSeoDataChange,
}: CatalogBrowserProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const prefersReduced = useLumexReducedMotion();
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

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
    setPriceRange,
    setInStock,
    setDiscounted,
    setSort,
    setPage,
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
    pageSize: 24,
    q: filters.q.trim() || undefined,
    categoryIds: resolvedCategoryIds,
    brandIds: resolvedBrandIds,
    minPrice: filters.minPrice,
    maxPrice: filters.maxPrice,
    inStock: filters.inStock || undefined,
    discounted: filters.discounted || undefined,
    sort: filters.sort,
  });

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

  const sidebarContent = (
    <FilterSidebar
      filters={filters}
      categories={categories}
      brands={brands}
      lockedCategorySlug={lockedCategorySlug}
      lockedBrandSlug={lockedBrandSlug}
      onToggleCategory={toggleCategory}
      onToggleBrand={toggleBrand}
      onPriceChange={setPriceRange}
      onInStockChange={setInStock}
      onDiscountedChange={setDiscounted}
      onClearAll={clearAll}
      activeFilterCount={activeFilterCount}
    />
  );

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-8">
      <aside className="hidden w-64 shrink-0 rounded-md border border-alabaster-200 bg-alabaster-50 p-5 shadow-1 lg:sticky lg:top-32 lg:block lg:max-h-[calc(100vh-9rem)] lg:overflow-y-auto lg:overscroll-contain">
        {sidebarContent}
      </aside>

      <div className="min-w-0 flex-1 space-y-5">
        <CatalogToolbar
          total={total}
          sort={filters.sort}
          onSortChange={setSort}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          onOpenMobileFilters={() => setMobileFiltersOpen(true)}
          activeFilterCount={activeFilterCount}
        />

        <ActiveFilterChips
          filters={filters}
          categoriesBySlug={categoriesBySlug}
          brandsBySlug={brandsBySlug}
          lockedCategorySlug={lockedCategorySlug}
          lockedBrandSlug={lockedBrandSlug}
          onRemove={removeFilter}
          onClearAll={clearAll}
        />

        {productsQuery.isError ? (
          <ErrorState onRetry={() => void productsQuery.refetch()} />
        ) : (
          <ProductGrid
            products={products}
            loading={isInitialLoading}
            skeletonCount={12}
            cols={3}
            viewMode={viewMode}
            brandsById={brandsById}
            staggerKey={`${filters.page}-${filters.sort}-${filters.categories.join(',')}-${filters.brands.join(',')}-${filters.inStock}-${filters.discounted}-${filters.minPrice ?? ''}-${filters.maxPrice ?? ''}`}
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
          side="left"
          className="w-[310px] overflow-y-auto p-0 sm:max-w-xs"
        >
          <SheetHeader className="border-b border-alabaster-200 px-5 py-4">
            <SheetTitle>{t('catalog.filters.title')}</SheetTitle>
          </SheetHeader>
          <div className="p-5">{sidebarContent}</div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
