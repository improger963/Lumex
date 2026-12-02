import { useTranslation } from 'react-i18next';
import { LayoutGrid, List, SlidersHorizontal } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { ProductSort } from '../../services/types';
import { Button } from '../ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';

type CatalogToolbarProps = {
  total: number;
  sort: ProductSort;
  onSortChange: (sort: ProductSort) => void;
  viewMode: 'grid' | 'list';
  onViewModeChange: (mode: 'grid' | 'list') => void;
  onOpenMobileFilters?: () => void;
  activeFilterCount?: number;
  showFilterButton?: boolean;
};

export function CatalogToolbar({
  total,
  sort,
  onSortChange,
  viewMode,
  onViewModeChange,
  onOpenMobileFilters,
  activeFilterCount = 0,
  showFilterButton = true,
}: CatalogToolbarProps) {
  const { t } = useTranslation();

  const sortLabels: Record<ProductSort, string> = {
    new: t('catalog.sort.new'),
    featured: t('catalog.sort.featured'),
    price_asc: t('catalog.sort.price_asc'),
    price_desc: t('catalog.sort.price_desc'),
    name: t('catalog.sort.name'),
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-lumex-mist/85 bg-white px-4 py-3 lumex-specular">
      <div className="flex items-center gap-3">
        {showFilterButton && onOpenMobileFilters && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenMobileFilters}
            className="lg:hidden"
          >
            <SlidersHorizontal className="size-4" />
            <span>{t('catalog.filters.mobileButton')}</span>
            {activeFilterCount > 0 && (
              <span className="ml-0.5 inline-flex min-w-5 items-center justify-center rounded-sm bg-lumex-graphite px-1.5 font-mono text-[11px] font-semibold text-white tabular-nums">
                {activeFilterCount}
              </span>
            )}
          </Button>
        )}

        <p
          aria-live="polite"
          className="text-small font-medium text-lumex-stone tabular-nums"
        >
          {t('catalog.resultCount', { count: total })}
        </p>
      </div>

      <div className="flex items-center gap-2.5">
        <div className="flex items-center gap-2">
          <span className="hidden text-small text-lumex-stone sm:inline">
            {t('catalog.sort.label')}:
          </span>
          <Select
            value={sort}
            onValueChange={(value) => {
              if (value) onSortChange(value as ProductSort);
            }}
          >
            <SelectTrigger
              aria-label={t('catalog.sort.label')}
              className="h-11 sm:h-9 min-w-[165px] bg-card border-lumex-mist text-lumex-graphite"
            >
              <SelectValue>{sortLabels[sort]}</SelectValue>
            </SelectTrigger>
            <SelectContent align="end">
              <SelectItem value="new">{sortLabels.new}</SelectItem>
              <SelectItem value="featured">{sortLabels.featured}</SelectItem>
              <SelectItem value="price_asc">{sortLabels.price_asc}</SelectItem>
              <SelectItem value="price_desc">
                {sortLabels.price_desc}
              </SelectItem>
              <SelectItem value="name">{sortLabels.name}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div
          className="inline-flex items-center rounded-md border border-lumex-mist bg-lumex-sand p-0.5"
          role="group"
          aria-label={t('common.gridView')}
        >
          <button
            type="button"
            onClick={() => onViewModeChange('grid')}
            aria-label={t('common.gridView')}
            aria-pressed={viewMode === 'grid'}
            className={cn(
              'inline-flex size-11 sm:size-8 items-center justify-center rounded-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint-deep',
              viewMode === 'grid'
                ? 'bg-card text-lumex-graphite shadow-soft'
                : 'text-lumex-stone hover:text-lumex-graphite',
            )}
          >
            <LayoutGrid className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange('list')}
            aria-label={t('common.listView')}
            aria-pressed={viewMode === 'list'}
            className={cn(
              'inline-flex size-11 sm:size-8 items-center justify-center rounded-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint-deep',
              viewMode === 'list'
                ? 'bg-card text-lumex-graphite shadow-soft'
                : 'text-lumex-stone hover:text-lumex-graphite',
            )}
          >
            <List className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
