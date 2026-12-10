import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown } from 'lucide-react';
import type { ProductFiltersState } from '../../hooks/useProductFilters';
import { cn, getLocalized } from '../../lib/utils';
import type { Brand, Category, Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { CollapseRegion } from '../common/MotionPrimitives';
import { PriceRange } from '../common/PriceRange';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Separator } from '../ui/separator';

export type SpecFacetOption = {
  specKey: string;
  keyLabel: string;
  valueLabel: string;
  count: number;
};

export type SpecFacetGroup = {
  groupLabel: string;
  options: SpecFacetOption[];
};

/** Delivery is not a catalog filter: availability is the only stock-side facet. */
export type FilterSidebarProps = {
  filters: ProductFiltersState;
  categories: Category[];
  brands: Brand[];
  categoryCounts?: Record<string, number>;
  brandCounts?: Record<string, number>;
  inStockCount?: number;
  specGroups?: SpecFacetGroup[];
  lockedCategorySlug?: string;
  lockedBrandSlug?: string;
  onToggleCategory: (slug: string) => void;
  onToggleBrand: (slug: string) => void;
  onToggleSpecKey?: (specKey: string) => void;
  onPriceChange: (min?: number, max?: number) => void;
  onInStockChange: (val: boolean) => void;
  onDiscountedChange: (val: boolean) => void;
  onClearAll: () => void;
  activeFilterCount: number;
  priceCeiling?: number;
  showHeader?: boolean;
};

function CollapsibleFilterGroup({
  title,
  defaultOpen = true,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="sr-only">{title}</legend>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-controls={contentId}
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-control text-left text-small font-semibold text-ink transition-colors duration-(--motion-button) hover:text-emerald-800 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
      >
        <span className="min-w-0 break-words">{title}</span>
        <ChevronDown
          className={cn(
            'size-4 text-ink-muted transition-transform duration-(--motion-standard) motion-reduce:transition-none',
            open && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </button>
      <CollapseRegion open={open} id={contentId} keepMounted>
        {children}
      </CollapseRegion>
    </fieldset>
  );
}

export function FilterSidebar({
  filters,
  categories,
  brands,
  categoryCounts,
  brandCounts,
  inStockCount,
  specGroups = [],
  lockedCategorySlug,
  lockedBrandSlug,
  onToggleCategory,
  onToggleBrand,
  onToggleSpecKey,
  onPriceChange,
  onInStockChange,
  onDiscountedChange,
  onClearAll,
  activeFilterCount,
  priceCeiling,
  showHeader = true,
}: FilterSidebarProps) {
  const { t } = useTranslation();
  const idPrefix = useId();
  const [showAllBrands, setShowAllBrands] = useState(false);
  const collapsedBrands = brands.filter((brand, index) => index < 6 || filters.brands.includes(brand.slug) || brand.slug === lockedBrandSlug);
  const visibleBrands = showAllBrands ? brands : collapsedBrands;
  const lang = useUiStore((s) => s.lang) as Locale;
  const countBadgeClass =
    'shrink-0 text-caption font-medium text-ink-muted tabular-nums';
  const filterRowClass =
    'flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-control px-2 py-2 text-small text-ink transition-colors duration-(--motion-button) hover:bg-surface-muted motion-reduce:transition-none select-none sm:min-h-10 sm:py-1 [@media(pointer:coarse)]:min-h-11 has-[[data-state=checked]]:bg-emerald-50 has-[[data-checked]]:bg-emerald-50';

  const topCategories = categories.filter((c) => !c.parentId);
  const childrenByParent = new Map<string, Category[]>();
  for (const cat of categories) {
    if (cat.parentId) {
      const list = childrenByParent.get(cat.parentId) ?? [];
      list.push(cat);
      childrenByParent.set(cat.parentId, list);
    }
  }

  const orderedCategories: { category: Category; depth: number }[] = [];
  for (const parent of topCategories) {
    orderedCategories.push({ category: parent, depth: 0 });
    const kids = childrenByParent.get(parent.id) ?? [];
    for (const kid of kids) {
      orderedCategories.push({ category: kid, depth: 1 });
    }
  }

  return (
    <div className="space-y-4">
      {showHeader && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-heading text-h4 font-bold text-ink">
            {t('catalog.filters.title')}
          </h2>
          {activeFilterCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onClearAll}
              className="min-h-11 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800"
            >
              {t('catalog.clearAll')}
            </Button>
          )}
        </div>
      )}

      <CollapsibleFilterGroup title={t('catalog.filters.category')}>
        <div className="space-y-1">
          {orderedCategories.map(({ category, depth }) => {
            const isLocked = lockedCategorySlug === category.slug;
            const checked =
              isLocked || filters.categories.includes(category.slug);
            const disabled = Boolean(lockedCategorySlug);
            const checkboxId = `${idPrefix}-filter-cat-${category.slug}`;
            const count = categoryCounts?.[category.id];

            return (
              <label
                key={category.id}
                htmlFor={checkboxId}
                className={cn(
                  'flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-control px-2 py-2 text-small leading-snug text-ink transition-colors duration-(--motion-button) hover:bg-surface-muted motion-reduce:transition-none select-none sm:min-h-10 sm:py-1 [@media(pointer:coarse)]:min-h-11 has-[[data-state=checked]]:bg-emerald-50 has-[[data-checked]]:bg-emerald-50',
                  depth > 0 && 'pl-5',
                  disabled && !isLocked && 'cursor-not-allowed opacity-50',
                  isLocked && 'font-semibold text-emerald-800',
                )}
              >
                <span className="flex min-w-0 items-start gap-3">
                  <Checkbox
                    id={checkboxId}
                    checked={checked}
                    disabled={disabled}
                    onCheckedChange={() => onToggleCategory(category.slug)}
                    className="mt-1 shrink-0"
                  />
                  <span className="break-words leading-snug">
                    {getLocalized(category.name, lang)}
                  </span>
                </span>
                {typeof count === 'number' && (
                  <span className={countBadgeClass}>
                    {count}
                  </span>
                )}
              </label>
            );
          })}
        </div>
      </CollapsibleFilterGroup>

      <Separator />

      <CollapsibleFilterGroup title={t('catalog.filters.brand')}>
        <div id={`${idPrefix}-brand-options`} className="space-y-1">
          {visibleBrands.map((brand) => {
            const isLocked = lockedBrandSlug === brand.slug;
            const checked = isLocked || filters.brands.includes(brand.slug);
            const disabled = Boolean(lockedBrandSlug);
            const checkboxId = `${idPrefix}-filter-brand-${brand.slug}`;
            const count = brandCounts?.[brand.id];

            return (
              <label
                key={brand.id}
                htmlFor={checkboxId}
                className={cn(
                  'flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-control px-2 py-2 text-small text-ink transition-colors duration-(--motion-button) hover:bg-surface-muted motion-reduce:transition-none select-none sm:min-h-10 sm:py-1 [@media(pointer:coarse)]:min-h-11 has-[[data-state=checked]]:bg-emerald-50 has-[[data-checked]]:bg-emerald-50',
                  disabled && !isLocked && 'cursor-not-allowed opacity-50',
                  isLocked && 'font-semibold text-emerald-800',
                )}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <Checkbox
                    id={checkboxId}
                    checked={checked}
                    disabled={disabled}
                    onCheckedChange={() => onToggleBrand(brand.slug)}
                  />
                  <span className="break-words">{brand.name}</span>
                </span>
                {typeof count === 'number' && (
                  <span className={countBadgeClass}>
                    {count}
                  </span>
                )}
              </label>
            );
          })}
        </div>
        {brands.length > collapsedBrands.length && (
          <button
            type="button"
            onClick={() => setShowAllBrands((value) => !value)}
            aria-expanded={showAllBrands}
            aria-controls={`${idPrefix}-brand-options`}
            className="mt-1 min-h-11 rounded-control px-2 text-left text-caption font-semibold text-emerald-800 hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            {showAllBrands ? t('catalog.filters.showLess') : t('catalog.filters.showMore', { count: brands.length - collapsedBrands.length })}
          </button>
        )}
      </CollapsibleFilterGroup>

      <Separator />

      <CollapsibleFilterGroup title={t('catalog.filters.price')}>
        <PriceRange
          minPrice={filters.minPrice}
          maxPrice={filters.maxPrice}
          onChange={onPriceChange}
          priceCeiling={priceCeiling}
        />
      </CollapsibleFilterGroup>

      <Separator />

      <CollapsibleFilterGroup title={t('catalog.filters.availability')}>
        <label htmlFor={`${idPrefix}-filter-in-stock`} className={filterRowClass}>
          <span className="flex min-w-0 items-center gap-3">
            <Checkbox
              id={`${idPrefix}-filter-in-stock`}
              checked={filters.inStock}
              onCheckedChange={(val) => onInStockChange(Boolean(val))}
            />
            <span className="min-w-0 break-words">
              {t('catalog.filters.inStockOnly')}
            </span>
          </span>
          {typeof inStockCount === 'number' && (
            <span className={countBadgeClass}>{inStockCount}</span>
          )}
        </label>
      </CollapsibleFilterGroup>

      {specGroups.length > 0 && onToggleSpecKey && (
        <>
          <Separator />
          <CollapsibleFilterGroup title={t('searchExtra.specFilters')}>
            <div className="space-y-3">
              {specGroups.map((group) => (
                <div key={group.groupLabel} className="space-y-2">
                  <p className="text-caption font-semibold text-ink-muted">
                    {group.groupLabel}
                  </p>
                  <div className="space-y-1">
                    {group.options.map((opt) => {
                      const checked = filters.specKeys.includes(opt.specKey);
                      const checkboxId = `${idPrefix}-filter-spec-${opt.specKey}`;
                      return (
                        <label
                          key={opt.specKey}
                          htmlFor={checkboxId}
                          className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-control px-2 py-2 text-small text-ink transition-colors duration-(--motion-button) hover:bg-surface-muted motion-reduce:transition-none select-none sm:min-h-10 sm:py-1 [@media(pointer:coarse)]:min-h-11 has-[[data-state=checked]]:bg-emerald-50 has-[[data-checked]]:bg-emerald-50"
                        >
                          <span className="flex min-w-0 items-center gap-3">
                            <Checkbox
                              id={checkboxId}
                              checked={checked}
                              onCheckedChange={() => onToggleSpecKey(opt.specKey)}
                            />
                            <span className="break-words">{opt.valueLabel}</span>
                          </span>
                          <span className={countBadgeClass}>
                            {opt.count}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </CollapsibleFilterGroup>
        </>
      )}

      <Separator />

      <fieldset className="space-y-3">
        <legend className="sr-only">{t('catalog.filterDiscounted')}</legend>
        <label
          htmlFor={`${idPrefix}-filter-discounted`}
          className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control px-2 py-2 text-small font-medium text-ink transition-colors duration-(--motion-button) hover:bg-surface-muted motion-reduce:transition-none select-none sm:min-h-10 sm:py-1 [@media(pointer:coarse)]:min-h-11 has-[[data-state=checked]]:bg-emerald-50 has-[[data-checked]]:bg-emerald-50"
        >
          <Checkbox
            id={`${idPrefix}-filter-discounted`}
            checked={filters.discounted}
            onCheckedChange={(val) => onDiscountedChange(Boolean(val))}
          />
          <span>{t('catalog.filterDiscounted')}</span>
        </label>
      </fieldset>

      {showHeader && activeFilterCount > 0 && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-11 w-full"
          onClick={onClearAll}
        >
          {t('catalog.clearAll')}
        </Button>
      )}
    </div>
  );
}
