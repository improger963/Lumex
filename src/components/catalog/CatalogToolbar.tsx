import { useTranslation } from 'react-i18next';
import { LayoutGrid, List, SlidersHorizontal } from 'lucide-react';
import type { CatalogPageSize } from '../../hooks/useProductFilters';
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
  pageSize?: CatalogPageSize;
  onPageSizeChange?: (size: CatalogPageSize) => void;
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
  pageSize,
  onPageSizeChange,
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
    relevance: t('searchExtra.sortRelevance'),
    price_asc: t('catalog.sort.price_asc'),
    price_desc: t('catalog.sort.price_desc'),
    name: t('catalog.sort.name'),
    delivery_asc: t('delivery.filters.sortFastest'),
  };

  return (
    <div className="sticky top-14 z-20 flex flex-wrap items-center justify-between gap-2.5 rounded-card border border-border-subtle bg-surface/95 px-3.5 py-3 shadow-1 backdrop-blur-sm sm:static sm:gap-3 sm:bg-surface sm:px-4 sm:py-3.5 sm:backdrop-blur-none [@media(max-height:460px)]:static">
      <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
        {showFilterButton && onOpenMobileFilters && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenMobileFilters}
            className="min-h-11 lg:hidden sm:min-h-9"
          >
            <SlidersHorizontal className="size-4" />
            <span>{t('catalog.filters.mobileButton')}</span>
            {activeFilterCount > 0 && (
              <span className="ml-0.5 inline-flex min-w-5 items-center justify-center rounded-full bg-emerald-700 px-1.5 text-caption font-bold text-white tabular-nums">
                {activeFilterCount}
              </span>
            )}
          </Button>
        )}

        <p
          aria-live="polite"
          className="font-sans text-small font-semibold text-ink-muted tabular-nums whitespace-nowrap"
        >
          {t('catalog.resultCount', { count: total })}
        </p>
      </div>

      <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end sm:gap-2.5">
        {pageSize !== undefined && onPageSizeChange && (
          <div className="hidden items-center gap-1.5 sm:flex">
            <span className="hidden text-small text-ink-muted md:inline">
              {t('searchExtra.perPage')}
            </span>
            <Select
              value={String(pageSize)}
              onValueChange={(value) => {
                const parsed = Number(value) as CatalogPageSize;
                if (parsed === 12 || parsed === 24 || parsed === 48) {
                  onPageSizeChange(parsed);
                }
              }}
            >
              <SelectTrigger
                aria-label={t('searchExtra.perPage')}
                className="h-10 w-[76px] font-sans font-semibold tabular-nums text-ink sm:h-9"
              >
                <SelectValue>{pageSize}</SelectValue>
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="12">12</SelectItem>
                <SelectItem value="24">24</SelectItem>
                <SelectItem value="48">48</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
          <span className="hidden text-small text-ink-muted sm:inline">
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
              className="h-11 w-full min-w-[140px] text-ink sm:h-9 sm:w-auto sm:min-w-[165px]"
            >
              <SelectValue>{sortLabels[sort]}</SelectValue>
            </SelectTrigger>
            <SelectContent align="end">
              <SelectItem value="new">{sortLabels.new}</SelectItem>
              <SelectItem value="featured">{sortLabels.featured}</SelectItem>
              <SelectItem value="relevance">{sortLabels.relevance}</SelectItem>
              <SelectItem value="price_asc">{sortLabels.price_asc}</SelectItem>
              <SelectItem value="price_desc">
                {sortLabels.price_desc}
              </SelectItem>
              <SelectItem value="name">{sortLabels.name}</SelectItem>
              <SelectItem value="delivery_asc">{sortLabels.delivery_asc}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div
          className="inline-flex shrink-0 items-center rounded-full border border-border-subtle bg-surface-muted p-0.5"
          role="group"
          aria-label={t('common.gridView')}
        >
          <button
            type="button"
            onClick={() => onViewModeChange('grid')}
            aria-label={t('common.gridView')}
            aria-pressed={viewMode === 'grid'}
            className={cn(
              'inline-flex size-10 items-center justify-center rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 sm:size-8 [@media(pointer:coarse)]:size-11',
              viewMode === 'grid'
                ? 'bg-surface text-ink shadow-1'
                : 'text-ink-muted hover:text-ink',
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
              'inline-flex size-10 items-center justify-center rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 sm:size-8 [@media(pointer:coarse)]:size-11',
              viewMode === 'list'
                ? 'bg-surface text-ink shadow-1'
                : 'text-ink-muted hover:text-ink',
            )}
          >
            <List className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
