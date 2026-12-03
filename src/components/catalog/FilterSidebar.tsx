import { useTranslation } from 'react-i18next';
import type { ProductFiltersState } from '../../hooks/useProductFilters';
import { cn, getLocalized } from '../../lib/utils';
import type { Brand, Category, Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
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

type FilterSidebarProps = {
  filters: ProductFiltersState;
  categories: Category[];
  brands: Brand[];
  categoryCounts?: Record<string, number>;
  brandCounts?: Record<string, number>;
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
};

export function FilterSidebar({
  filters,
  categories,
  brands,
  categoryCounts,
  brandCounts,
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
}: FilterSidebarProps) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;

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
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-serif text-h4 font-medium text-ink">
          {t('catalog.filters.title')}
        </h2>
        {activeFilterCount > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={onClearAll}
            className="text-ink underline underline-offset-4 hover:text-emerald-700"
          >
            {t('catalog.clearAll')}
          </Button>
        )}
      </div>

      <fieldset className="space-y-2.5">
        <legend className="text-overline uppercase text-ink-muted">
          {t('catalog.filters.category')}
        </legend>
        <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
          {orderedCategories.map(({ category, depth }) => {
            const isLocked = lockedCategorySlug === category.slug;
            const checked =
              isLocked || filters.categories.includes(category.slug);
            const disabled = Boolean(lockedCategorySlug);
            const checkboxId = `filter-cat-${category.slug}`;
            const count = categoryCounts?.[category.id];

            return (
              <label
                key={category.id}
                htmlFor={checkboxId}
                className={cn(
                  'flex cursor-pointer items-start justify-between gap-2 text-small leading-snug text-ink select-none',
                  depth > 0 && 'pl-5',
                  disabled && !isLocked && 'cursor-not-allowed opacity-50',
                  isLocked && 'font-medium text-emerald-700',
                )}
              >
                <span className="flex items-start gap-2.5">
                  <Checkbox
                    id={checkboxId}
                    checked={checked}
                    disabled={disabled}
                    onCheckedChange={() => onToggleCategory(category.slug)}
                    className="mt-0.5 shrink-0"
                  />
                  <span className="leading-snug">
                    {getLocalized(category.name, lang)}
                  </span>
                </span>
                {typeof count === 'number' && (
                  <span className="shrink-0 font-mono text-[11px] text-ink-subtle tabular-nums">
                    {count}
                  </span>
                )}
              </label>
            );
          })}
        </div>
      </fieldset>

      <Separator />

      <fieldset className="space-y-2.5">
        <legend className="text-overline uppercase text-ink-muted">
          {t('catalog.filters.brand')}
        </legend>
        <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
          {brands.map((brand) => {
            const isLocked = lockedBrandSlug === brand.slug;
            const checked = isLocked || filters.brands.includes(brand.slug);
            const disabled = Boolean(lockedBrandSlug);
            const checkboxId = `filter-brand-${brand.slug}`;
            const count = brandCounts?.[brand.id];

            return (
              <label
                key={brand.id}
                htmlFor={checkboxId}
                className={cn(
                  'flex cursor-pointer items-center justify-between gap-2 text-small text-ink select-none',
                  disabled && !isLocked && 'cursor-not-allowed opacity-50',
                  isLocked && 'font-medium text-emerald-700',
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Checkbox
                    id={checkboxId}
                    checked={checked}
                    disabled={disabled}
                    onCheckedChange={() => onToggleBrand(brand.slug)}
                  />
                  <span className="truncate">{brand.name}</span>
                </span>
                {typeof count === 'number' && (
                  <span className="shrink-0 font-mono text-[11px] text-ink-subtle tabular-nums">
                    {count}
                  </span>
                )}
              </label>
            );
          })}
        </div>
      </fieldset>

      <Separator />

      <fieldset className="space-y-2.5">
        <legend className="text-overline uppercase text-ink-muted">
          {t('catalog.filters.price')}
        </legend>
        <PriceRange
          minPrice={filters.minPrice}
          maxPrice={filters.maxPrice}
          onChange={onPriceChange}
        />
      </fieldset>

      {specGroups.length > 0 && onToggleSpecKey && (
        <>
          <Separator />
          <fieldset className="space-y-3">
            <legend className="text-overline uppercase text-ink-muted">
              {t('searchExtra.specFilters')}
            </legend>
            <div className="max-h-64 space-y-3 overflow-y-auto pr-1">
              {specGroups.map((group) => (
                <div key={group.groupLabel} className="space-y-1.5">
                  <p className="text-caption font-semibold text-ink-muted">
                    {group.groupLabel}
                  </p>
                  <div className="space-y-1.5">
                    {group.options.map((opt) => {
                      const checked = filters.specKeys.includes(opt.specKey);
                      const checkboxId = `filter-spec-${opt.specKey}`;
                      return (
                        <label
                          key={opt.specKey}
                          htmlFor={checkboxId}
                          className="flex cursor-pointer items-center justify-between gap-2 text-small text-ink select-none"
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <Checkbox
                              id={checkboxId}
                              checked={checked}
                              onCheckedChange={() => onToggleSpecKey(opt.specKey)}
                            />
                            <span className="truncate">{opt.valueLabel}</span>
                          </span>
                          <span className="shrink-0 font-mono text-[11px] text-ink-subtle tabular-nums">
                            {opt.count}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </fieldset>
        </>
      )}

      <Separator />

      <fieldset className="space-y-2.5">
        <legend className="sr-only">{t('catalog.filters.inStockOnly')}</legend>
        <label
          htmlFor="filter-in-stock"
          className="flex cursor-pointer items-center gap-2.5 text-small font-medium text-ink select-none"
        >
          <Checkbox
            id="filter-in-stock"
            checked={filters.inStock}
            onCheckedChange={(val) => onInStockChange(Boolean(val))}
          />
          <span>{t('catalog.filters.inStockOnly')}</span>
        </label>
        <label
          htmlFor="filter-discounted"
          className="flex cursor-pointer items-center gap-2.5 text-small font-medium text-ink select-none"
        >
          <Checkbox
            id="filter-discounted"
            checked={filters.discounted}
            onCheckedChange={(val) => onDiscountedChange(Boolean(val))}
          />
          <span>{t('catalog.filterDiscounted')}</span>
        </label>
      </fieldset>

      {activeFilterCount > 0 && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-full"
          onClick={onClearAll}
        >
          {t('catalog.clearAll')}
        </Button>
      )}
    </div>
  );
}
