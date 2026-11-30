import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import {
  Pagination as UiPagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from '../ui/pagination';
import { cn } from '../../lib/utils';

type CatalogPaginationProps = {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
};

function buildPageList(
  current: number,
  total: number,
): (number | 'ellipsis')[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }

  const pages: (number | 'ellipsis')[] = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  if (left > 2) {
    pages.push('ellipsis');
  }
  for (let i = left; i <= right; i++) {
    pages.push(i);
  }
  if (right < total - 1) {
    pages.push('ellipsis');
  }
  pages.push(total);
  return pages;
}

export function CatalogPagination({
  page,
  totalPages,
  onPageChange,
}: CatalogPaginationProps) {
  const { t } = useTranslation();
  const location = useLocation();

  if (totalPages <= 1) return null;

  const getPageHref = (targetPage: number) => {
    const params = new URLSearchParams(location.search);
    if (targetPage <= 1) {
      params.delete('page');
    } else {
      params.set('page', String(targetPage));
    }
    const qs = params.toString();
    return qs ? `${location.pathname}?${qs}` : location.pathname;
  };

  const pageItems = buildPageList(page, totalPages);

  return (
    <UiPagination className="pt-4">
      <PaginationContent>
        <PaginationItem>
          <PaginationPrevious
            text={t('common.previous')}
            href={getPageHref(Math.max(1, page - 1))}
            aria-disabled={page <= 1}
            className={cn(page <= 1 && 'pointer-events-none opacity-45')}
            onClick={(e) => {
              e.preventDefault();
              if (page > 1) onPageChange(page - 1);
            }}
          />
        </PaginationItem>

        {pageItems.map((item, idx) =>
          item === 'ellipsis' ? (
            <PaginationItem key={`ellipsis-${idx}`}>
              <PaginationEllipsis />
            </PaginationItem>
          ) : (
            <PaginationItem key={item}>
              <PaginationLink
                href={getPageHref(item)}
                isActive={item === page}
                className={cn(
                  'font-mono tabular-nums',
                  item === page &&
                    'border-lumex-amber bg-lumex-amber-soft text-lumex-graphite font-semibold',
                )}
                onClick={(e) => {
                  e.preventDefault();
                  if (item !== page) onPageChange(item);
                }}
              >
                {item}
              </PaginationLink>
            </PaginationItem>
          ),
        )}

        <PaginationItem>
          <PaginationNext
            text={t('common.next')}
            href={getPageHref(Math.min(totalPages, page + 1))}
            aria-disabled={page >= totalPages}
            className={cn(
              page >= totalPages && 'pointer-events-none opacity-45',
            )}
            onClick={(e) => {
              e.preventDefault();
              if (page < totalPages) onPageChange(page + 1);
            }}
          />
        </PaginationItem>
      </PaginationContent>
    </UiPagination>
  );
}
