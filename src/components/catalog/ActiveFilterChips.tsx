import { useTranslation } from 'react-i18next';
import { Lock, X } from 'lucide-react';
import type { ProductFiltersState } from '../../hooks/useProductFilters';
import { formatAmd, getLocalized } from '../../lib/utils';
import type { Brand, Category, Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { Button } from '../ui/button';

type ActiveFilterChipsProps = {
  filters: ProductFiltersState;
  categoriesBySlug: Record<string, Category>;
  brandsBySlug: Record<string, Brand>;
  lockedCategorySlug?: string;
  lockedBrandSlug?: string;
  onRemove: (
    type:
      | 'category'
      | 'brand'
      | 'minPrice'
      | 'maxPrice'
      | 'inStock'
      | 'discounted',
    slug?: string,
  ) => void;
  onClearAll: () => void;
};

export function ActiveFilterChips({
  filters,
  categoriesBySlug,
  brandsBySlug,
  lockedCategorySlug,
  lockedBrandSlug,
  onRemove,
  onClearAll,
}: ActiveFilterChipsProps) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;

  const hasRemovable =
    (!lockedCategorySlug && filters.categories.length > 0) ||
    (!lockedBrandSlug && filters.brands.length > 0) ||
    filters.minPrice !== undefined ||
    filters.maxPrice !== undefined ||
    filters.inStock ||
    filters.discounted;

  if (!hasRemovable && !lockedCategorySlug && !lockedBrandSlug) {
    return null;
  }

  return (
    <div
      className="flex flex-wrap items-center gap-2"
      aria-label={t('catalog.activeFilters')}
    >
      {lockedCategorySlug && (
        <span className="inline-flex h-8 items-center gap-1.5 rounded-pill border border-lumex-mint/40 bg-lumex-mint-soft px-3 text-caption font-medium text-lumex-graphite">
          <Lock className="size-3 text-lumex-graphite" />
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
        <span className="inline-flex h-8 items-center gap-1.5 rounded-pill border border-lumex-mint/40 bg-lumex-mint-soft px-3 text-caption font-medium text-lumex-graphite">
          <Lock className="size-3 text-lumex-graphite" />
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
              className="inline-flex h-8 items-center gap-1.5 rounded-pill border border-lumex-mist bg-white px-3 text-caption font-medium text-lumex-graphite transition-colors hover:border-lumex-mint hover:bg-lumex-sand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint"
            >
              <span>{label}</span>
              <X className="size-3.5 text-lumex-stone" />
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
              className="inline-flex h-8 items-center gap-1.5 rounded-pill border border-lumex-mist bg-white px-3 text-caption font-medium text-lumex-graphite transition-colors hover:border-lumex-mint hover:bg-lumex-sand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint"
            >
              <span>{brand?.name ?? slug}</span>
              <X className="size-3.5 text-lumex-stone" />
            </button>
          );
        })}

      {filters.minPrice !== undefined && (
        <button
          type="button"
          onClick={() => onRemove('minPrice')}
          className="inline-flex h-8 items-center gap-1.5 rounded-pill border border-lumex-mist bg-white px-3 font-mono text-caption font-medium text-lumex-graphite tabular-nums transition-colors hover:border-lumex-mint hover:bg-lumex-sand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint"
        >
          <span>
            {t('catalog.filters.priceMin')}: {formatAmd(filters.minPrice)}
          </span>
          <X className="size-3.5 text-lumex-stone" />
        </button>
      )}

      {filters.maxPrice !== undefined && (
        <button
          type="button"
          onClick={() => onRemove('maxPrice')}
          className="inline-flex h-8 items-center gap-1.5 rounded-pill border border-lumex-mist bg-white px-3 font-mono text-caption font-medium text-lumex-graphite tabular-nums transition-colors hover:border-lumex-mint hover:bg-lumex-sand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint"
        >
          <span>
            {t('catalog.filters.priceMax')}: {formatAmd(filters.maxPrice)}
          </span>
          <X className="size-3.5 text-lumex-stone" />
        </button>
      )}

      {filters.inStock && (
        <button
          type="button"
          onClick={() => onRemove('inStock')}
          className="inline-flex h-8 items-center gap-1.5 rounded-pill border border-lumex-mist bg-white px-3 text-caption font-medium text-lumex-graphite transition-colors hover:border-lumex-mint hover:bg-lumex-sand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint"
        >
          <span>{t('catalog.filters.inStockOnly')}</span>
          <X className="size-3.5 text-lumex-stone" />
        </button>
      )}

      {filters.discounted && (
        <button
          type="button"
          onClick={() => onRemove('discounted')}
          className="inline-flex h-8 items-center gap-1.5 rounded-pill border border-lumex-mist bg-white px-3 text-caption font-medium text-lumex-graphite transition-colors hover:border-lumex-mint hover:bg-lumex-sand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint"
        >
          <span>{t('catalog.filterDiscounted')}</span>
          <X className="size-3.5 text-lumex-stone" />
        </button>
      )}

      {hasRemovable && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={onClearAll}
          className="text-lumex-stone hover:text-lumex-graphite"
        >
          {t('catalog.clearAll')}
        </Button>
      )}
    </div>
  );
}
