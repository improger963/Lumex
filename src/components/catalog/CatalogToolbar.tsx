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
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-alabaster-200 bg-alabaster-50 px-4 py-3 shadow-1">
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
              <span className="ml-0.5 inline-flex min-w-5 items-center justify-center rounded-xs bg-emerald-600 px-1.5 font-mono text-[11px] font-semibold text-alabaster-50 tabular-nums">
                {activeFilterCount}
              </span>
            )}
          </Button>
        )}

        <p
          aria-live="polite"
          className="font-mono text-caption font-medium text-ink-muted tabular-nums"
        >
          {t('catalog.resultCount', { count: total })}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {pageSize !== undefined && onPageSizeChange && (
          <div className="flex items-center gap-1.5">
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
                className="h-11 w-[74px] border-alabaster-300 bg-alabaster-50 font-mono text-ink sm:h-9"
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

        <div className="flex items-center gap-2">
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
              className="h-11 min-w-[165px] border-alabaster-300 bg-alabaster-50 text-ink sm:h-9"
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
            </SelectContent>
          </Select>
        </div>

        <div
          className="inline-flex items-center rounded-xs border border-alabaster-200 bg-alabaster-100 p-0.5"
          role="group"
          aria-label={t('common.gridView')}
        >
          <button
            type="button"
            onClick={() => onViewModeChange('grid')}
            aria-label={t('common.gridView')}
            aria-pressed={viewMode === 'grid'}
            className={cn(
              'inline-flex size-11 items-center justify-center rounded-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 sm:size-8',
              viewMode === 'grid'
                ? 'bg-alabaster-50 text-ink shadow-1'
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
              'inline-flex size-11 items-center justify-center rounded-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 sm:size-8',
              viewMode === 'list'
                ? 'bg-alabaster-50 text-ink shadow-1'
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
