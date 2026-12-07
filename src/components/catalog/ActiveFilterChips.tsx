import { useTranslation } from 'react-i18next';
import { Lock, X } from 'lucide-react';
import type { ProductFiltersState } from '../../hooks/useProductFilters';
import type { RegionOption } from '../../lib/constants';
import { formatAmd, getLocalized } from '../../lib/utils';
import type { Brand, Category, Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { Button } from '../ui/button';

type ActiveFilterChipsProps = {
  filters: ProductFiltersState;
  categoriesBySlug: Record<string, Category>;
  brandsBySlug: Record<string, Brand>;
  specLabelsByKey?: Record<string, string>;
  regions?: RegionOption[];
  lockedCategorySlug?: string;
  lockedBrandSlug?: string;
  onRemove: (
    type:
      | 'q'
      | 'category'
      | 'brand'
      | 'spec'
      | 'minPrice'
      | 'maxPrice'
      | 'inStock'
      | 'discounted'
      | 'delivery'
      | 'pickupToday'
      | 'freeShipping'
      | 'onOrder'
      | 'region',
    slug?: string,
  ) => void;
  onClearAll: () => void;
};

export function ActiveFilterChips({
  filters,
  categoriesBySlug,
  brandsBySlug,
  specLabelsByKey = {},
  regions = [],
  lockedCategorySlug,
  lockedBrandSlug,
  onRemove,
  onClearAll,
}: ActiveFilterChipsProps) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;

  const trimmedQ = filters.q.trim();
  const activeRegion = regions.find((region) => region.id === filters.region);
  const hasRemovable =
    Boolean(trimmedQ) ||
    (!lockedCategorySlug && filters.categories.length > 0) ||
    (!lockedBrandSlug && filters.brands.length > 0) ||
    filters.specKeys.length > 0 ||
    filters.minPrice !== undefined ||
    filters.maxPrice !== undefined ||
    filters.inStock ||
    filters.discounted ||
    filters.deliverySpeed !== 'any' ||
    filters.pickupToday ||
    filters.freeShipping ||
    filters.onOrder ||
    Boolean(activeRegion);

  if (!hasRemovable && !lockedCategorySlug && !lockedBrandSlug) {
    return null;
  }

  const chipBtnClass =
    'inline-flex max-w-full shrink-0 min-h-9 [@media(pointer:coarse)]:min-h-11 items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-left text-caption font-medium text-emerald-900 transition-colors hover:border-emerald-600/50 hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 [&>span]:min-w-0 [&>span]:break-words';

  return (
    <div
      className="flex flex-nowrap items-center gap-2 overflow-x-auto overscroll-x-contain pb-2 md:flex-wrap md:overflow-visible md:pb-0"
      role="group"
      aria-label={t('catalog.activeFilters')}
    >
      {trimmedQ && (
        <button
          type="button"
          onClick={() => onRemove('q')}
          className={chipBtnClass}
        >
          <span>{t('catalog.searchChip', { q: trimmedQ })}</span>
          <X className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
        </button>
      )}
      {lockedCategorySlug && (
        <span className="inline-flex h-9 shrink-0 items-center gap-2 rounded-control border border-emerald-100 bg-emerald-50 px-4 text-caption font-semibold text-emerald-800 whitespace-nowrap">
          <Lock className="size-3" />
          <span>
            {t('catalog.filters.lockedCategory', {
              name: categoriesBySlug[lockedCategorySlug]
                ? getLocalized(categoriesBySlug[lockedCategorySlug].name, lang)
                : lockedCategorySlug,
            })}
          </span>
        </span>
      )}

      {lockedBrandSlug && (
        <span className="inline-flex h-9 items-center gap-2 rounded-control border border-emerald-100 bg-emerald-50 px-4 text-caption font-semibold text-emerald-800 whitespace-nowrap">
          <Lock className="size-3" />
          <span>
            {t('catalog.filters.lockedBrand', {
              name: brandsBySlug[lockedBrandSlug]?.name ?? lockedBrandSlug,
            })}
          </span>
        </span>
      )}

      {!lockedCategorySlug &&
        filters.categories.map((slug) => {
          const cat = categoriesBySlug[slug];
          const label = cat ? getLocalized(cat.name, lang) : slug;
          return (
            <button
              key={`cat-${slug}`}
              type="button"
              onClick={() => onRemove('category', slug)}
              className={chipBtnClass}
            >
              <span>{label}</span>
              <X className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
            </button>
          );
        })}

      {!lockedBrandSlug &&
        filters.brands.map((slug) => {
          const brand = brandsBySlug[slug];
          return (
            <button
              key={`brand-${slug}`}
              type="button"
              onClick={() => onRemove('brand', slug)}
              className={chipBtnClass}
            >
              <span>{brand?.name ?? slug}</span>
              <X className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
            </button>
          );
        })}

      {filters.specKeys.map((specKey) => {
        const label =
          specLabelsByKey[specKey] ?? specKey.split('::').join(': ');
        return (
          <button
            key={`spec-${specKey}`}
            type="button"
            onClick={() => onRemove('spec', specKey)}
            className={chipBtnClass}
          >
            <span>{label}</span>
            <X className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
          </button>
        );
      })}

      {filters.minPrice !== undefined && (
        <button
          type="button"
          onClick={() => onRemove('minPrice')}
          className={`${chipBtnClass} font-sans tabular-nums`}
        >
          <span>
            {t('catalog.filters.priceMin')}: {formatAmd(filters.minPrice)}
          </span>
          <X className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
        </button>
      )}

      {filters.maxPrice !== undefined && (
        <button
          type="button"
          onClick={() => onRemove('maxPrice')}
          className={`${chipBtnClass} font-sans tabular-nums`}
        >
          <span>
            {t('catalog.filters.priceMax')}: {formatAmd(filters.maxPrice)}
          </span>
          <X className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
        </button>
      )}

      {filters.inStock && (
        <button
          type="button"
          onClick={() => onRemove('inStock')}
          className={chipBtnClass}
        >
          <span>{t('catalog.filters.inStockOnly')}</span>
          <X className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
        </button>
      )}

      {filters.discounted && (
        <button
          type="button"
          onClick={() => onRemove('discounted')}
          className={chipBtnClass}
        >
          <span>{t('catalog.filterDiscounted')}</span>
          <X className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
        </button>
      )}

      {filters.deliverySpeed !== 'any' && (
        <button
          type="button"
          onClick={() => onRemove('delivery')}
          className={chipBtnClass}
          data-testid="delivery-chip-speed"
        >
          <span>
            {t('delivery.filters.activePrefix')}:{' '}
            {t(`delivery.filters.${filters.deliverySpeed}`)}
          </span>
          <X className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
        </button>
      )}

      {filters.pickupToday && (
        <button
          type="button"
          onClick={() => onRemove('pickupToday')}
          className={chipBtnClass}
        >
          <span>{t('delivery.filters.pickupToday')}</span>
          <X className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
        </button>
      )}

      {filters.freeShipping && (
        <button
          type="button"
          onClick={() => onRemove('freeShipping')}
          className={chipBtnClass}
        >
          <span>{t('delivery.filters.freeShipping')}</span>
          <X className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
        </button>
      )}

      {filters.onOrder && (
        <button
          type="button"
          onClick={() => onRemove('onOrder')}
          className={chipBtnClass}
        >
          <span>{t('delivery.filters.onOrder')}</span>
          <X className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
        </button>
      )}

      {activeRegion && (
        <button
          type="button"
          onClick={() => onRemove('region')}
          className={chipBtnClass}
        >
          <span>
            {t('delivery.filters.regionLabel')}:{' '}
            {getLocalized(activeRegion.name, lang)}
          </span>
          <X className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
        </button>
      )}

      {hasRemovable && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={onClearAll}
          className="min-h-11 shrink-0 rounded-full text-ink-muted hover:text-ink"
        >
          {t('catalog.clearAll')}
        </Button>
      )}
    </div>
  );
}
