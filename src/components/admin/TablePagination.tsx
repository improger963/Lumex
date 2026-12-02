import { useTranslation } from 'react-i18next';
import { Pagination } from '../common/Pagination';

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

  if (total === 0) return null;

  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  return (
    <Pagination
      page={page}
      totalPages={totalPages}
      onPageChange={onPageChange}
      prevLabel={t('admin.common.pagination.prev')}
      nextLabel={t('admin.common.pagination.next')}
      summaryLabel={t('admin.common.pagination.showing', { from, to, total })}
      pageSize={pageSize}
      pageSizeOptions={pageSizeOptions}
      onPageSizeChange={onPageSizeChange}
      perPageLabel={t('admin.common.pagination.perPage')}
    />
  );
}
