import { useTranslation } from 'react-i18next';
import { useLumexReducedMotion } from '../../lib/motion';
import { cn } from '../../lib/utils';
import {
  Pagination as UiPagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from '../ui/pagination';

export type PaginationProps = {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  getPageHref?: (page: number) => string;
  prevLabel?: string;
  nextLabel?: string;
  summaryLabel?: string;
  pageSize?: number;
  pageSizeOptions?: number[];
  onPageSizeChange?: (pageSize: number) => void;
  perPageLabel?: string;
  scrollToTop?: boolean;
  className?: string;
};

export function buildPaginationHref(
  pathname: string,
  search: string,
  targetPage: number,
): string {
  const params = new URLSearchParams(search);
  if (targetPage <= 1) {
    params.delete('page');
  } else {
    params.set('page', String(targetPage));
  }
  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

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

export function Pagination({
  page,
  totalPages,
  onPageChange,
  getPageHref,
  prevLabel,
  nextLabel,
  summaryLabel,
  pageSize,
  pageSizeOptions,
  onPageSizeChange,
  perPageLabel,
  scrollToTop = true,
  className,
}: PaginationProps) {
  const { t } = useTranslation();
  const prefersReduced = useLumexReducedMotion();

  const hasMetaControls = Boolean(summaryLabel || onPageSizeChange);
  if (totalPages <= 1 && !hasMetaControls) return null;

  const safeTotalPages = Math.max(1, totalPages);
  const pageItems = buildPageList(page, safeTotalPages);
  const resolvedPrev = prevLabel ?? t('common.previous');
  const resolvedNext = nextLabel ?? t('common.next');

  const handleSelect = (targetPage: number) => {
    if (targetPage === page || targetPage < 1 || targetPage > safeTotalPages) {
      return;
    }
    onPageChange(targetPage);
    if (scrollToTop && typeof window !== 'undefined' && window.scrollY > 120) {
      window.scrollTo({
        top: 0,
        left: 0,
        behavior: prefersReduced ? 'auto' : 'smooth',
      });
    }
  };

  const navBlock =
    safeTotalPages > 1 ? (
      <UiPagination
        className={cn(hasMetaControls ? 'mx-0 w-auto justify-end' : 'pt-4')}
      >
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious
              text={resolvedPrev}
              href={getPageHref ? getPageHref(Math.max(1, page - 1)) : undefined}
              disabled={page <= 1}
              onClick={(e) => {
                if (getPageHref) e.preventDefault();
                handleSelect(page - 1);
              }}
            />
          </PaginationItem>

          {pageItems.map((item, idx) =>
            item === 'ellipsis' ? (
              <PaginationItem key={`ellipsis-${idx}`} className="hidden sm:list-item">
                <PaginationEllipsis />
              </PaginationItem>
            ) : (
              <PaginationItem key={item} className="hidden sm:list-item">
                <PaginationLink
                  href={getPageHref ? getPageHref(item) : undefined}
                  isActive={item === page}
                  onClick={(e) => {
                    if (getPageHref) e.preventDefault();
                    handleSelect(item);
                  }}
                >
                  {item}
                </PaginationLink>
              </PaginationItem>
            ),
          )}

          <PaginationItem className="sm:hidden">
            <span className="inline-flex min-h-11 items-center rounded-full border border-border-subtle bg-surface px-4 font-sans text-small font-semibold text-ink tabular-nums">
              {page} / {safeTotalPages}
            </span>
          </PaginationItem>

          <PaginationItem>
            <PaginationNext
              text={resolvedNext}
              href={getPageHref
                ? getPageHref(Math.min(safeTotalPages, page + 1))
                : undefined}
              disabled={page >= safeTotalPages}
              onClick={(e) => {
                if (getPageHref) e.preventDefault();
                handleSelect(page + 1);
              }}
            />
          </PaginationItem>
        </PaginationContent>
      </UiPagination>
    ) : null;

  if (!hasMetaControls) {
    return navBlock ? <div className={className}>{navBlock}</div> : null;
  }

  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-card border border-border-subtle bg-surface px-5 py-3.5 text-small shadow-1 sm:flex-row sm:items-center sm:justify-between',
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-3 text-ink-muted">
        {summaryLabel && <span className="tabular-nums">{summaryLabel}</span>}
        {onPageSizeChange && pageSizeOptions && pageSize !== undefined && (
          <label className="inline-flex cursor-pointer items-center gap-2 text-caption">
            {perPageLabel && <span>{perPageLabel}</span>}
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              className="h-10 sm:h-9 rounded-control border border-border-strong bg-surface px-2.5 font-sans text-caption font-medium tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {navBlock}
    </div>
  );
}
