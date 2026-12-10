import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { Lock, X } from 'lucide-react';
import type { ProductFiltersState } from '../../hooks/useProductFilters';
import { LUMEX_EASE, MOTION_DURATION, useLumexReducedMotion } from '../../lib/motion';
import { formatAmd, getLocalized } from '../../lib/utils';
import type { Brand, Category, Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { Button } from '../ui/button';

type ActiveFilterChipsProps = {
  filters: ProductFiltersState;
  categoriesBySlug: Record<string, Category>;
  brandsBySlug: Record<string, Brand>;
  specLabelsByKey?: Record<string, string>;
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
      | 'discounted',
    slug?: string,
  ) => void;
  onClearAll: () => void;
};

export function ActiveFilterChips({
  filters,
  categoriesBySlug,
  brandsBySlug,
  specLabelsByKey = {},
  lockedCategorySlug,
  lockedBrandSlug,
  onRemove,
  onClearAll,
}: ActiveFilterChipsProps) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const prefersReduced = useLumexReducedMotion();

  const trimmedQ = filters.q.trim();
  const hasRemovable =
    Boolean(trimmedQ) ||
    (!lockedCategorySlug && filters.categories.length > 0) ||
    (!lockedBrandSlug && filters.brands.length > 0) ||
    filters.specKeys.length > 0 ||
    filters.minPrice !== undefined ||
    filters.maxPrice !== undefined ||
    filters.inStock ||
    filters.discounted;

  if (!hasRemovable && !lockedCategorySlug && !lockedBrandSlug) {
    return null;
  }

  const chipBtnClass =
    'inline-flex max-w-full shrink-0 min-h-9 [@media(pointer:coarse)]:min-h-11 items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-left text-caption font-medium text-emerald-900 transition-colors duration-(--motion-button) hover:border-emerald-600/50 hover:bg-emerald-100 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 motion-reduce:transition-none motion-reduce:transform-none [&>span]:min-w-0 [&>span]:break-words';

  const chipTransition = {
    duration: prefersReduced ? 0 : MOTION_DURATION.micro,
    ease: LUMEX_EASE,
  };
  const chipMotionProps = {
    initial: prefersReduced ? false : { opacity: 0, scale: 0.94 },
    animate: { opacity: 1, scale: 1 },
    exit: prefersReduced ? undefined : { opacity: 0, scale: 0.94 },
    transition: chipTransition,
  };

  return (
    <div
      className="flex flex-nowrap items-center gap-2 overflow-x-auto overscroll-x-contain pb-2 md:flex-wrap md:overflow-visible md:pb-0"
      role="group"
      aria-label={t('catalog.activeFilters')}
    >
      {lockedCategorySlug && (
        <span className="inline-flex min-h-9 max-w-full shrink-0 items-center gap-2 rounded-control border border-emerald-100 bg-emerald-50 px-4 py-1 text-caption font-semibold text-emerald-800 [&>span:last-child]:min-w-0 [&>span:last-child]:truncate">
          <Lock className="size-3 shrink-0" />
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
        <span className="inline-flex min-h-9 max-w-full shrink-0 items-center gap-2 rounded-control border border-emerald-100 bg-emerald-50 px-4 py-1 text-caption font-semibold text-emerald-800 [&>span:last-child]:min-w-0 [&>span:last-child]:truncate">
          <Lock className="size-3 shrink-0" />
          <span>
            {t('catalog.filters.lockedBrand', {
              name: brandsBySlug[lockedBrandSlug]?.name ?? lockedBrandSlug,
            })}
          </span>
        </span>
      )}

      <AnimatePresence initial={false}>
        {trimmedQ && (
          <motion.button
            key="chip-q"
            type="button"
            onClick={() => onRemove('q')}
            className={chipBtnClass}
            {...chipMotionProps}
          >
            <span>{t('catalog.searchChip', { q: trimmedQ })}</span>
            <X className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
          </motion.button>
        )}

        {!lockedCategorySlug &&
          filters.categories.map((slug) => {
            const cat = categoriesBySlug[slug];
            const label = cat ? getLocalized(cat.name, lang) : slug;
            return (
              <motion.button
                key={`cat-${slug}`}
                type="button"
                onClick={() => onRemove('category', slug)}
                className={chipBtnClass}
                {...chipMotionProps}
              >
                <span>{label}</span>
                <X className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
              </motion.button>
            );
          })}

        {!lockedBrandSlug &&
          filters.brands.map((slug) => {
            const brand = brandsBySlug[slug];
            return (
              <motion.button
                key={`brand-${slug}`}
                type="button"
                onClick={() => onRemove('brand', slug)}
                className={chipBtnClass}
                {...chipMotionProps}
              >
                <span>{brand?.name ?? slug}</span>
                <X className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
              </motion.button>
            );
          })}

        {filters.specKeys.map((specKey) => {
          const label =
            specLabelsByKey[specKey] ?? specKey.split('::').join(': ');
          return (
            <motion.button
              key={`spec-${specKey}`}
              type="button"
              onClick={() => onRemove('spec', specKey)}
              className={chipBtnClass}
              {...chipMotionProps}
            >
              <span>{label}</span>
              <X className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
            </motion.button>
          );
        })}

        {filters.minPrice !== undefined && (
          <motion.button
            key="chip-min-price"
            type="button"
            onClick={() => onRemove('minPrice')}
            className={`${chipBtnClass} font-sans tabular-nums`}
            {...chipMotionProps}
          >
            <span>
              {t('catalog.filters.priceMin')}: {formatAmd(filters.minPrice)}
            </span>
            <X className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
          </motion.button>
        )}

        {filters.maxPrice !== undefined && (
          <motion.button
            key="chip-max-price"
            type="button"
            onClick={() => onRemove('maxPrice')}
            className={`${chipBtnClass} font-sans tabular-nums`}
            {...chipMotionProps}
          >
            <span>
              {t('catalog.filters.priceMax')}: {formatAmd(filters.maxPrice)}
            </span>
            <X className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
          </motion.button>
        )}

        {filters.inStock && (
          <motion.button
            key="chip-in-stock"
            type="button"
            onClick={() => onRemove('inStock')}
            className={chipBtnClass}
            {...chipMotionProps}
          >
            <span>{t('catalog.filters.inStockOnly')}</span>
            <X className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
          </motion.button>
        )}

        {filters.discounted && (
          <motion.button
            key="chip-discounted"
            type="button"
            onClick={() => onRemove('discounted')}
            className={chipBtnClass}
            {...chipMotionProps}
          >
            <span>{t('catalog.filterDiscounted')}</span>
            <X className="size-4 shrink-0 text-emerald-800" aria-hidden="true" />
          </motion.button>
        )}
      </AnimatePresence>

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
