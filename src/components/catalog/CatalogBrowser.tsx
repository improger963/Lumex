import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { useBrands } from '../../hooks/useBrands';
import { useCategories } from '../../hooks/useCategories';
import { useDeliveryContext } from '../../hooks/useDelivery';
import { useProductFilters } from '../../hooks/useProductFilters';
import { useProducts } from '../../hooks/useProducts';
import { REGIONS } from '../../lib/constants';
import {
  estimateDelivery,
  isPickupReadyToday,
  matchesDeliverySpeed,
  resolveMethodForRegion,
} from '../../lib/delivery';
import { useLumexReducedMotion } from '../../lib/motion';
import { getLocalized } from '../../lib/utils';
import type {
  Brand,
  Category,
  DeliveryEstimate,
  DeliverySpeedFilter,
  Locale,
  PublicProduct,
} from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { EmptyState } from '../common/EmptyState';
import { ErrorState } from '../common/ErrorState';
import { Pagination, buildPaginationHref } from '../common/Pagination';
import { ProductGrid } from '../product/ProductGrid';
import { Button } from '../ui/button';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '../ui/sheet';
import { ActiveFilterChips } from './ActiveFilterChips';
import { CatalogToolbar } from './CatalogToolbar';
import {
  FilterSidebar,
  type DeliveryFilterCounts,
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
    setDeliverySpeed,
    setPickupToday,
    setFreeShipping,
    setOnOrder,
    setDeliveryRegion,
    setSort,
    setPage,
    setPageSize,
    removeFilter,
    clearAll,
  } = useProductFilters({ lockedCategorySlug, lockedBrandSlug });

  const { settings: storeSettings, now: deliveryNow } = useDeliveryContext();
  const deliveryRegions =
    storeSettings.regions && storeSettings.regions.length > 0
      ? storeSettings.regions
      : REGIONS;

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
    deliverySpeed: filters.deliverySpeed,
    deliveryRegion: filters.region,
    pickupToday: filters.pickupToday || undefined,
    freeShipping: filters.freeShipping || undefined,
    onOrder: filters.onOrder || undefined,
  });

  // Both pools ask for the same "everything the sidebar counts" snapshot, so they
  // are built from one literal: identical params hash to one TanStack key and the
  // two observers share a single request instead of scanning the catalog twice.
  // Only a locked category/brand narrows the facet pool, which is what keeps its
  // counts global on a normal catalog page.
  const poolBaseParams = useMemo(
    () => ({ page: 1, pageSize: 1000, sort: 'new' as const, activeOnly: true }),
    [],
  );

  // Same filters minus the delivery constraints: the delivery group counts are
  // bucketed from this list, so they always match what the grid will show.
  const deliveryPoolQuery = useProducts({
    ...poolBaseParams,
    q: filters.q.trim() || undefined,
    categoryIds: resolvedCategoryIds,
    brandIds: resolvedBrandIds,
    specKeys: filters.specKeys.length > 0 ? filters.specKeys : undefined,
    minPrice: filters.minPrice,
    maxPrice: filters.maxPrice,
    inStock: filters.inStock || undefined,
    discounted: filters.discounted || undefined,
  });

  const facetPoolQuery = useProducts(
    lockedCategorySlug || lockedBrandSlug
      ? {
          ...poolBaseParams,
          categoryIds: lockedCategorySlug ? resolvedCategoryIds : undefined,
          brandIds: lockedBrandSlug ? resolvedBrandIds : undefined,
        }
      : poolBaseParams,
  );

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

  // Delivery group counts — one estimate per product, the same function the API
  // uses to filter, so the badge always equals the number of visible cards.
  const deliveryCounts = useMemo<DeliveryFilterCounts>(() => {
    const pool = deliveryPoolQuery.data?.items ?? [];
    const methodId = resolveMethodForRegion(filters.region);
    const estimateCache = new Map<string, DeliveryEstimate>();
    const estimateOf = (product: PublicProduct): DeliveryEstimate => {
      const cached = estimateCache.get(product.id);
      if (cached) return cached;
      const estimate = estimateDelivery(
        product,
        1,
        methodId,
        filters.region,
        deliveryNow,
        storeSettings,
      );
      estimateCache.set(product.id, estimate);
      return estimate;
    };

    const speed: Record<DeliverySpeedFilter, number> = {
      any: pool.length,
      today: 0,
      tomorrow: 0,
      upto3: 0,
      upto7: 0,
    };
    let inStock = 0;
    let pickupToday = 0;
    let freeShipping = 0;
    let onOrder = 0;
    const freeThreshold = storeSettings.freeShippingThreshold;

    for (const product of pool) {
      const estimate = estimateOf(product);
      if (estimate.available) {
        if (matchesDeliverySpeed(estimate, 'today')) speed.today += 1;
        if (matchesDeliverySpeed(estimate, 'tomorrow')) speed.tomorrow += 1;
        if (matchesDeliverySpeed(estimate, 'upto3')) speed.upto3 += 1;
        if (matchesDeliverySpeed(estimate, 'upto7')) speed.upto7 += 1;
      }
      if (product.stock > 0) inStock += 1;
      if (isPickupReadyToday(product, deliveryNow, storeSettings)) pickupToday += 1;
      if (typeof freeThreshold !== 'number' || freeThreshold <= 0 || product.price >= freeThreshold) {
        freeShipping += 1;
      }
      if (estimate.mode === 'on_order' || estimate.mode === 'out_of_stock') onOrder += 1;
    }

    return { speed, inStock, pickupToday, freeShipping, onOrder };
  }, [deliveryPoolQuery.data?.items, filters.region, deliveryNow, storeSettings]);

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

  const renderSidebar = (showHeader = true) => (
    <FilterSidebar
      showHeader={showHeader}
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
      priceCeiling={Math.max(0, ...(facetPoolQuery.data?.items ?? []).map((product) => product.price))}
      deliveryCounts={deliveryCounts}
      regions={deliveryRegions}
      onDeliverySpeedChange={setDeliverySpeed}
      onPickupTodayChange={setPickupToday}
      onFreeShippingChange={setFreeShipping}
      onOnOrderChange={setOnOrder}
      onRegionChange={setDeliveryRegion}
    />
  );

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <aside className="hidden w-60 shrink-0 rounded-card border border-border-subtle bg-surface p-4 lg:sticky lg:top-24 lg:block lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto lg:overscroll-contain xl:w-64">
        {renderSidebar()}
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
          activeFilterCount={activeFilterCount}
        />

        <ActiveFilterChips
          filters={filters}
          categoriesBySlug={categoriesBySlug}
          brandsBySlug={brandsBySlug}
          specLabelsByKey={specLabelsByKey}
          regions={deliveryRegions}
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
            cols="catalog"
            viewMode={viewMode}
            brandsById={brandsById}
            priorityCount={4}
            staggerKey={`${filters.page}-${filters.pageSize}-${filters.sort}-${filters.categories.join(',')}-${filters.brands.join(',')}-${filters.specKeys.join(',')}-${filters.inStock}-${filters.discounted}-${filters.minPrice ?? ''}-${filters.maxPrice ?? ''}-${filters.deliverySpeed}-${filters.region}-${filters.pickupToday}-${filters.freeShipping}-${filters.onOrder}`}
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
          className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 data-[side=bottom]:h-[92dvh]"
        >
          <SheetHeader className="shrink-0 flex-row items-center justify-between gap-3 border-b border-border-subtle bg-surface px-5 py-3">
            <SheetTitle>
              {t('catalog.filters.title')}{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </SheetTitle>
            <SheetClose aria-label={t('common.close')} className="inline-flex size-11 shrink-0 items-center justify-center rounded-control text-ink-muted hover:bg-surface-muted">
              <X className="size-5" aria-hidden="true" />
            </SheetClose>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">
            {renderSidebar(false)}
          </div>
          <div className="safe-bottom-bar flex shrink-0 flex-wrap items-center gap-3 border-t border-border-subtle bg-surface px-5 pt-4">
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
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
