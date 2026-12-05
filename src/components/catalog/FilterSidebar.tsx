import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown } from 'lucide-react';
import type { ProductFiltersState } from '../../hooks/useProductFilters';
import type { RegionOption } from '../../lib/constants';
import { cn, getLocalized } from '../../lib/utils';
import type { Brand, Category, DeliverySpeedFilter, Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { PriceRange } from '../common/PriceRange';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { RadioGroup, RadioGroupItem } from '../ui/radio-group';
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

/** Delivery-speed radios: `any` first so the default is always visible. */
const DELIVERY_SPEED_OPTIONS: DeliverySpeedFilter[] = [
  'any',
  'today',
  'tomorrow',
  'upto3',
  'upto7',
];

export type DeliveryFilterCounts = {
  speed?: Partial<Record<DeliverySpeedFilter, number>>;
  inStock?: number;
  pickupToday?: number;
  freeShipping?: number;
  onOrder?: number;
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
  deliveryCounts?: DeliveryFilterCounts;
  regions?: RegionOption[];
  onDeliverySpeedChange?: (speed: DeliverySpeedFilter) => void;
  onPickupTodayChange?: (val: boolean) => void;
  onFreeShippingChange?: (val: boolean) => void;
  onOnOrderChange?: (val: boolean) => void;
  onRegionChange?: (region: string) => void;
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
  return (
    <fieldset className="space-y-3">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center justify-between gap-2 text-left text-caption font-bold uppercase tracking-wider text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 sm:min-h-9"
      >
        <span>{title}</span>
        <ChevronDown
          className={cn(
            'size-4 text-ink-muted transition-transform duration-200',
            open && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </button>
      {open && <div>{children}</div>}
    </fieldset>
  );
}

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
  deliveryCounts,
  regions = [],
  onDeliverySpeedChange,
  onPickupTodayChange,
  onFreeShippingChange,
  onOnOrderChange,
  onRegionChange,
}: FilterSidebarProps) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const countBadgeClass =
    'shrink-0 rounded-full bg-surface-muted px-2 py-0.5 text-caption font-medium text-ink-muted tabular-nums';
  const deliveryRowClass =
    'flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-control px-2 py-2 text-small text-ink transition-colors hover:bg-surface-muted select-none sm:min-h-9 sm:px-1.5 sm:py-1';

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
        <h2 className="font-heading text-h4 font-bold text-ink">
          {t('catalog.filters.title')}
        </h2>
        {activeFilterCount > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={onClearAll}
            className="rounded-full text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800"
          >
            {t('catalog.clearAll')}
          </Button>
        )}
      </div>

      <CollapsibleFilterGroup title={t('catalog.filters.category')}>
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
                  'flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-control px-2 py-2 text-small leading-snug text-ink transition-colors hover:bg-surface-muted select-none sm:min-h-9 sm:px-1.5 sm:py-1',
                  depth > 0 && 'pl-5',
                  disabled && !isLocked && 'cursor-not-allowed opacity-50',
                  isLocked && 'font-semibold text-emerald-800',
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
                  <span className="shrink-0 rounded-full bg-surface-muted px-2 py-0.5 text-caption font-medium text-ink-muted tabular-nums">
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
        <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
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
                  'flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-control px-2 py-2 text-small text-ink transition-colors hover:bg-surface-muted select-none sm:min-h-9 sm:px-1.5 sm:py-1',
                  disabled && !isLocked && 'cursor-not-allowed opacity-50',
                  isLocked && 'font-semibold text-emerald-800',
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
                  <span className="shrink-0 rounded-full bg-surface-muted px-2 py-0.5 text-caption font-medium text-ink-muted tabular-nums">
                    {count}
                  </span>
                )}
              </label>
            );
          })}
        </div>
      </CollapsibleFilterGroup>

      <Separator />

      <CollapsibleFilterGroup title={t('catalog.filters.price')}>
        <PriceRange
          minPrice={filters.minPrice}
          maxPrice={filters.maxPrice}
          onChange={onPriceChange}
        />
      </CollapsibleFilterGroup>

      <Separator />

      <CollapsibleFilterGroup title={t('delivery.filters.group')}>
        <div className="space-y-2.5">
          <RadioGroup
            value={filters.deliverySpeed}
            onValueChange={(value) =>
              onDeliverySpeedChange?.(value as DeliverySpeedFilter)
            }
            aria-label={t('delivery.filters.group')}
            className="gap-0.5"
          >
            {DELIVERY_SPEED_OPTIONS.map((option) => {
              const count = deliveryCounts?.speed?.[option];
              return (
                <label
                  key={option}
                  htmlFor={`delivery-speed-${option}`}
                  className={deliveryRowClass}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <RadioGroupItem
                      id={`delivery-speed-${option}`}
                      value={option}
                      data-testid={`delivery-filter-${option}`}
                    />
                    <span
                      className={cn(
                        'truncate',
                        filters.deliverySpeed === option &&
                          'font-semibold text-emerald-800',
                      )}
                    >
                      {t(`delivery.filters.${option}`)}
                    </span>
                  </span>
                  {typeof count === 'number' && (
                    <span className={countBadgeClass}>{count}</span>
                  )}
                </label>
              );
            })}
          </RadioGroup>

          <div className="space-y-0.5">
            <label htmlFor="filter-in-stock" className={deliveryRowClass}>
              <span className="flex min-w-0 items-center gap-2.5">
                <Checkbox
                  id="filter-in-stock"
                  checked={filters.inStock}
                  onCheckedChange={(val) => onInStockChange(Boolean(val))}
                />
                <span className="truncate">
                  {t('delivery.filters.inStockOnly')}
                </span>
              </span>
              {typeof deliveryCounts?.inStock === 'number' && (
                <span className={countBadgeClass}>{deliveryCounts.inStock}</span>
              )}
            </label>

            <label htmlFor="filter-pickup-today" className={deliveryRowClass}>
              <span className="flex min-w-0 items-center gap-2.5">
                <Checkbox
                  id="filter-pickup-today"
                  checked={filters.pickupToday}
                  onCheckedChange={(val) =>
                    onPickupTodayChange?.(Boolean(val))
                  }
                />
                <span className="truncate">
                  {t('delivery.filters.pickupToday')}
                </span>
              </span>
              {typeof deliveryCounts?.pickupToday === 'number' && (
                <span className={countBadgeClass}>
                  {deliveryCounts.pickupToday}
                </span>
              )}
            </label>

            <label htmlFor="filter-free-shipping" className={deliveryRowClass}>
              <span className="flex min-w-0 items-center gap-2.5">
                <Checkbox
                  id="filter-free-shipping"
                  checked={filters.freeShipping}
                  onCheckedChange={(val) =>
                    onFreeShippingChange?.(Boolean(val))
                  }
                />
                <span className="truncate">
                  {t('delivery.filters.freeShipping')}
                </span>
              </span>
              {typeof deliveryCounts?.freeShipping === 'number' && (
                <span className={countBadgeClass}>
                  {deliveryCounts.freeShipping}
                </span>
              )}
            </label>

            <label htmlFor="filter-on-order" className={deliveryRowClass}>
              <span className="flex min-w-0 items-center gap-2.5">
                <Checkbox
                  id="filter-on-order"
                  checked={filters.onOrder}
                  onCheckedChange={(val) => onOnOrderChange?.(Boolean(val))}
                />
                <span className="truncate">{t('delivery.filters.onOrder')}</span>
              </span>
              {typeof deliveryCounts?.onOrder === 'number' && (
                <span className={countBadgeClass}>
                  {deliveryCounts.onOrder}
                </span>
              )}
            </label>
          </div>

          {regions.length > 0 && onRegionChange && (
            <div className="flex flex-col gap-1.5 px-2 pt-1 sm:px-1.5">
              <label
                htmlFor="filter-delivery-region"
                className="text-caption font-medium text-ink-muted"
              >
                {t('delivery.filters.regionLabel')}
              </label>
              <select
                id="filter-delivery-region"
                value={filters.region}
                onChange={(event) => onRegionChange(event.target.value)}
                data-testid="delivery-region-select"
                className="h-11 w-full rounded-control border border-border-strong bg-surface px-2.5 text-small text-ink shadow-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/25 sm:h-9"
              >
                {regions.map((region) => (
                  <option key={region.id} value={region.id}>
                    {getLocalized(region.name, lang)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </CollapsibleFilterGroup>

      {specGroups.length > 0 && onToggleSpecKey && (
        <>
          <Separator />
          <CollapsibleFilterGroup title={t('searchExtra.specFilters')}>
            <div className="max-h-64 space-y-3 overflow-y-auto pr-1">
              {specGroups.map((group) => (
                <div key={group.groupLabel} className="space-y-1.5">
                  <p className="text-caption font-semibold text-ink-muted">
                    {group.groupLabel}
                  </p>
                  <div className="space-y-1">
                    {group.options.map((opt) => {
                      const checked = filters.specKeys.includes(opt.specKey);
                      const checkboxId = `filter-spec-${opt.specKey}`;
                      return (
                        <label
                          key={opt.specKey}
                          htmlFor={checkboxId}
                          className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-control px-2 py-2 text-small text-ink transition-colors hover:bg-surface-muted select-none sm:min-h-9 sm:px-1.5 sm:py-1"
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <Checkbox
                              id={checkboxId}
                              checked={checked}
                              onCheckedChange={() => onToggleSpecKey(opt.specKey)}
                            />
                            <span className="truncate">{opt.valueLabel}</span>
                          </span>
                          <span className="shrink-0 rounded-full bg-surface-muted px-2 py-0.5 text-caption font-medium text-ink-muted tabular-nums">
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

      <fieldset className="space-y-2.5">
        <legend className="sr-only">{t('catalog.filterDiscounted')}</legend>
        <label
          htmlFor="filter-discounted"
          className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-control px-2 py-2 text-small font-medium text-ink hover:bg-surface-muted select-none sm:min-h-9 sm:px-1.5 sm:py-1"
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
