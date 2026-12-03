import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useBrands } from '../../hooks/useBrands';
import { useCategories } from '../../hooks/useCategories';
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
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '../ui/sheet';
import { ActiveFilterChips } from './ActiveFilterChips';
import { CatalogToolbar } from './CatalogToolbar';
import { FilterSidebar, type SpecFacetGroup } from './FilterSidebar';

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
  const lang = useUiStore((s) => s.lang) as Locale;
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

  const facetPoolQuery = useProducts({
    page: 1,
    pageSize: 1000,
    activeOnly: true,
    categoryIds: lockedCategorySlug ? resolvedCategoryIds : undefined,
    brandIds: lockedBrandSlug ? resolvedBrandIds : undefined,
  });

  const { categoryCounts, brandCounts, specGroups, specLabelsByKey } = useMemo(() => {
    const allPool = facetPoolQuery.data?.items ?? [];
    const catCounts: Record<string, number> = {};
    const brCounts: Record<string, number> = {};

    for (const p of allPool) {
      catCounts[p.categoryId] = (catCounts[p.categoryId] ?? 0) + 1;
      brCounts[p.brandId] = (brCounts[p.brandId] ?? 0) + 1;
    }
    for (const cat of categories) {
      if (cat.parentId) {
        catCounts[cat.parentId] = (catCounts[cat.parentId] ?? 0) + (catCounts[cat.id] ?? 0);
      }
    }

    const specPool = allPool.filter((p) => {
      if (resolvedCategoryIds && !resolvedCategoryIds.includes(p.categoryId)) {
        return false;
      }
      if (resolvedBrandIds && !resolvedBrandIds.includes(p.brandId)) {
        return false;
      }
      return true;
    });

    const specMap = new Map<
      string,
      {
        groupLabel: string;
        options: Map<
          string,
          { specKey: string; keyLabel: string; valueLabel: string; count: number }
        >;
      }
    >();
    const labelsByKey: Record<string, string> = {};

    for (const p of specPool) {
      const seenForProduct = new Set<string>();
      for (const spec of p.specs) {
        const specKey = `${spec.key.hy}::${spec.value.hy}`;
        const keyLabel = getLocalized(spec.key, lang);
        const valueLabel = getLocalized(spec.value, lang);
        labelsByKey[specKey] = `${keyLabel}: ${valueLabel}`;
        if (seenForProduct.has(specKey)) continue;
        seenForProduct.add(specKey);

        let group = specMap.get(spec.key.hy);
        if (!group) {
          group = { groupLabel: keyLabel, options: new Map() };
          specMap.set(spec.key.hy, group);
        }
        const existing = group.options.get(specKey);
        if (existing) {
          existing.count += 1;
        } else {
          group.options.set(specKey, {
            specKey,
            keyLabel,
            valueLabel,
            count: 1,
          });
        }
      }
    }

    const groups: SpecFacetGroup[] = Array.from(specMap.values())
      .map((g) => ({
        groupLabel: g.groupLabel,
        options: Array.from(g.options.values())
          .sort((a, b) => b.count - a.count)
          .slice(0, 6),
      }))
      .filter((g) => g.options.length >= 2)
      .slice(0, 4);

    return {
      categoryCounts: catCounts,
      brandCounts: brCounts,
      specGroups: groups,
      specLabelsByKey: labelsByKey,
    };
  }, [facetPoolQuery.data?.items, categories, resolvedCategoryIds, resolvedBrandIds, lang]);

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
      categoryCounts={categoryCounts}
      brandCounts={brandCounts}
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
    />
  );

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-8">
      <aside className="hidden w-68 shrink-0 rounded-card border border-border-subtle bg-surface p-5 shadow-1 lg:sticky lg:top-32 lg:block lg:max-h-[calc(100dvh-9rem)] lg:overflow-y-auto lg:overscroll-contain">
        {sidebarContent}
      </aside>

      <div className="min-w-0 flex-1 space-y-5">
        <CatalogToolbar
          total={total}
          sort={filters.sort}
          onSortChange={setSort}
          pageSize={filters.pageSize}
          onPageSizeChange={setPageSize}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          onOpenMobileFilters={() => setMobileFiltersOpen(true)}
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
          <ErrorState onRetry={() => void productsQuery.refetch()} />
        ) : (
          <ProductGrid
            products={products}
            loading={isInitialLoading}
            skeletonCount={12}
            cols={3}
            viewMode={viewMode}
            brandsById={brandsById}
            staggerKey={`${filters.page}-${filters.pageSize}-${filters.sort}-${filters.categories.join(',')}-${filters.brands.join(',')}-${filters.specKeys.join(',')}-${filters.inStock}-${filters.discounted}-${filters.minPrice ?? ''}-${filters.maxPrice ?? ''}`}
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
          className="flex h-[92dvh] max-h-[92dvh] flex-col p-0"
        >
          <SheetHeader className="shrink-0 border-b border-border-subtle bg-surface px-5 py-4">
            <SheetTitle>{t('catalog.filters.title')}</SheetTitle>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto overscroll-contain p-5">
            {sidebarContent}
          </div>
          <div className="safe-bottom-bar flex shrink-0 items-center gap-3 border-t border-border-subtle bg-surface px-5 pt-3.5">
            {activeFilterCount > 0 && (
              <Button
                type="button"
                variant="outline"
                onClick={clearAll}
                className="shrink-0"
              >
                {t('catalog.clearAll')}
              </Button>
            )}
            <Button
              type="button"
              onClick={() => setMobileFiltersOpen(false)}
              className="flex-1"
            >
              {t('catalog.applyFiltersCount', { count: total })}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
