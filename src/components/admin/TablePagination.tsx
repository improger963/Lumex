import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLumexReducedMotion } from '../../lib/motion';
import { Button } from '../ui/button';

type TablePaginationProps = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  pageSizeOptions?: number[];
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
};

export function TablePagination({
  page,
  pageSize,
  total,
  totalPages,
  pageSizeOptions = [20, 50, 100],
  onPageChange,
  onPageSizeChange,
}: TablePaginationProps) {
  const { t } = useTranslation();
  const prefersReduced = useLumexReducedMotion();

  if (total === 0) return null;

  const handlePageSelect = (nextPage: number) => {
    onPageChange(nextPage);
    if (typeof window !== 'undefined' && window.scrollY > 120) {
      window.scrollTo({
        top: 0,
        left: 0,
        behavior: prefersReduced ? 'auto' : 'smooth',
      });
    }
  };

  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  const pages: number[] = [];
  const start = Math.max(1, page - 2);
  const end = Math.min(totalPages, page + 2);
  for (let p = start; p <= end; p++) pages.push(p);

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-lumex-mist bg-white px-4 py-3 text-small shadow-soft sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-wrap items-center gap-3 text-lumex-stone">
        <span className="tabular-nums">
          {t('admin.common.pagination.showing', { from, to, total })}
        </span>
        {onPageSizeChange && (
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-caption">
            <span>{t('admin.common.pagination.perPage')}</span>
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              className="h-8 rounded-md border border-lumex-mist bg-white px-2 font-mono text-caption text-lumex-graphite focus:outline-none focus:ring-2 focus:ring-lumex-mint"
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

      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => handlePageSelect(page - 1)}
          disabled={page <= 1}
        >
          <ChevronLeft className="size-4" />
          <span className="hidden sm:inline">{t('admin.common.pagination.prev')}</span>
        </Button>

        {pages.map((p) => (
          <Button
            key={p}
            type="button"
            variant={p === page ? 'default' : 'outline'}
            size="sm"
            onClick={() => handlePageSelect(p)}
            className="min-w-8 px-2 font-mono tabular-nums"
          >
            {p}
          </Button>
        ))}

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => handlePageSelect(page + 1)}
          disabled={page >= totalPages}
        >
          <span className="hidden sm:inline">{t('admin.common.pagination.next')}</span>
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}
