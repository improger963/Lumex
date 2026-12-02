import { useTranslation } from 'react-i18next';
import type { ProductFiltersState } from '../../hooks/useProductFilters';
import { cn, getLocalized } from '../../lib/utils';
import type { Brand, Category, Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { PriceRange } from '../common/PriceRange';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Separator } from '../ui/separator';

type FilterSidebarProps = {
  filters: ProductFiltersState;
  categories: Category[];
  brands: Brand[];
  lockedCategorySlug?: string;
  lockedBrandSlug?: string;
  onToggleCategory: (slug: string) => void;
  onToggleBrand: (slug: string) => void;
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
  lockedCategorySlug,
  lockedBrandSlug,
  onToggleCategory,
  onToggleBrand,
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
        <h2 className="font-heading text-base font-semibold text-lumex-graphite">
          {t('catalog.filters.title')}
        </h2>
        {activeFilterCount > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={onClearAll}
            className="text-lumex-graphite underline underline-offset-4 hover:text-lumex-stone"
          >
            {t('catalog.clearAll')}
          </Button>
        )}
      </div>

      <fieldset className="space-y-2.5">
        <legend className="text-small font-semibold text-lumex-graphite">
          {t('catalog.filters.category')}
        </legend>
        <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
          {orderedCategories.map(({ category, depth }) => {
            const isLocked = lockedCategorySlug === category.slug;
            const checked =
              isLocked || filters.categories.includes(category.slug);
            const disabled = Boolean(lockedCategorySlug);
            const checkboxId = `filter-cat-${category.slug}`;

            return (
              <label
                key={category.id}
                htmlFor={checkboxId}
                className={cn(
                  'flex cursor-pointer items-center gap-2.5 text-small text-lumex-graphite select-none',
                  depth > 0 && 'pl-5',
                  disabled && !isLocked && 'cursor-not-allowed opacity-50',
                  isLocked && 'font-medium text-lumex-graphite',
                )}
              >
                <Checkbox
                  id={checkboxId}
                  checked={checked}
                  disabled={disabled}
                  onCheckedChange={() => onToggleCategory(category.slug)}
                />
                <span className="truncate">
                  {getLocalized(category.name, lang)}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <Separator />

      <fieldset className="space-y-2.5">
        <legend className="text-small font-semibold text-lumex-graphite">
          {t('catalog.filters.brand')}
        </legend>
        <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
          {brands.map((brand) => {
            const isLocked = lockedBrandSlug === brand.slug;
            const checked = isLocked || filters.brands.includes(brand.slug);
            const disabled = Boolean(lockedBrandSlug);
            const checkboxId = `filter-brand-${brand.slug}`;

            return (
              <label
                key={brand.id}
                htmlFor={checkboxId}
                className={cn(
                  'flex cursor-pointer items-center gap-2.5 text-small text-lumex-graphite select-none',
                  disabled && !isLocked && 'cursor-not-allowed opacity-50',
                  isLocked && 'font-medium text-lumex-graphite',
                )}
              >
                <Checkbox
                  id={checkboxId}
                  checked={checked}
                  disabled={disabled}
                  onCheckedChange={() => onToggleBrand(brand.slug)}
                />
                <span className="truncate">{brand.name}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <Separator />

      <fieldset className="space-y-2.5">
        <legend className="text-small font-semibold text-lumex-graphite">
          {t('catalog.filters.price')}
        </legend>
        <PriceRange
          minPrice={filters.minPrice}
          maxPrice={filters.maxPrice}
          onChange={onPriceChange}
        />
      </fieldset>

      <Separator />

      <fieldset className="space-y-2.5">
        <legend className="sr-only">{t('catalog.filters.inStockOnly')}</legend>
        <label
          htmlFor="filter-in-stock"
          className="flex cursor-pointer items-center gap-2.5 text-small font-medium text-lumex-graphite select-none"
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
          className="flex cursor-pointer items-center gap-2.5 text-small font-medium text-lumex-graphite select-none"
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
