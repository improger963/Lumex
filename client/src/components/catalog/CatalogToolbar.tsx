import type { RefObject } from 'react';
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
  loading?: boolean;
  showResultCount?: boolean;
  sort: ProductSort;
  onSortChange: (sort: ProductSort) => void;
  pageSize?: CatalogPageSize;
  onPageSizeChange?: (size: CatalogPageSize) => void;
  viewMode: 'grid' | 'list';
  onViewModeChange: (mode: 'grid' | 'list') => void;
  onOpenMobileFilters?: () => void;
  filterTriggerRef?: RefObject<HTMLButtonElement | null>;
  activeFilterCount?: number;
  showFilterButton?: boolean;
};

export function CatalogToolbar({
  total,
  loading = false,
  showResultCount = true,
  sort,
  onSortChange,
  pageSize,
  onPageSizeChange,
  viewMode,
  onViewModeChange,
  onOpenMobileFilters,
  filterTriggerRef,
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
    <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border-default pb-4">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        {showFilterButton && onOpenMobileFilters && (
          <Button
            ref={filterTriggerRef}
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenMobileFilters}
            className="min-h-11 lg:hidden"
          >
            <SlidersHorizontal className="size-4" />
            <span>{t('catalog.filters.mobileButton')}</span>
            {activeFilterCount > 0 && (
              <span className="ml-1 inline-flex min-w-5 items-center justify-center rounded-small bg-lime-400 px-2 text-caption font-bold text-graphite-900 tabular-nums">
                {activeFilterCount}
              </span>
            )}
          </Button>
        )}

        {showResultCount && (
          <p
            aria-live="polite"
            className="flex min-h-6 items-center font-sans text-small font-semibold text-ink-muted tabular-nums"
          >
            {loading ? t('common.loading') : t('catalog.resultCount', { count: total })}
          </p>
        )}
      </div>

      <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end sm:gap-3">
        {pageSize !== undefined && onPageSizeChange && (
          <div className="hidden items-center gap-2 sm:flex">
            <span className="hidden text-small text-ink-muted 2xl:inline">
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
                className="h-11 w-[76px] bg-surface font-sans text-base font-semibold tabular-nums text-ink"
              >
                <SelectValue>{pageSize}</SelectValue>
              </SelectTrigger>
              <SelectContent align="end" className="[&_[data-slot=select-item]]:min-h-11">
                <SelectItem value="12">12</SelectItem>
                <SelectItem value="24">24</SelectItem>
                <SelectItem value="48">48</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
          <span className="hidden text-small text-ink-muted 2xl:inline">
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
              className="h-11 w-full min-w-0 bg-surface text-base text-ink sm:w-auto sm:min-w-[165px]"
            >
              <SelectValue className="min-w-0 truncate">{sortLabels[sort]}</SelectValue>
            </SelectTrigger>
            <SelectContent align="end" className="[&_[data-slot=select-item]]:min-h-11">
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
          className="inline-flex shrink-0 items-center gap-1 rounded-control border border-border-default bg-surface p-0.5"
          role="group"
          aria-label={t('common.gridView')}
        >
          <button
            type="button"
            onClick={() => onViewModeChange('grid')}
            aria-label={t('common.gridView')}
            aria-pressed={viewMode === 'grid'}
            className={cn(
              'inline-flex size-11 items-center justify-center rounded-control transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) active:scale-95 motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700',
              viewMode === 'grid'
                ? 'bg-lime-400 text-graphite-900'
                : 'text-ink-muted hover:text-ink',
            )}
          >
            <LayoutGrid className="size-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange('list')}
            aria-label={t('common.listView')}
            aria-pressed={viewMode === 'list'}
            className={cn(
              'inline-flex size-11 items-center justify-center rounded-control transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) active:scale-95 motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700',
              viewMode === 'list'
                ? 'bg-lime-400 text-graphite-900'
                : 'text-ink-muted hover:text-ink',
            )}
          >
            <List className="size-5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
