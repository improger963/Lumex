import { useLocation } from 'react-router-dom';
import { Pagination } from '../common/Pagination';

type CatalogPaginationProps = {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
};

export function CatalogPagination({
  page,
  totalPages,
  onPageChange,
}: CatalogPaginationProps) {
  const location = useLocation();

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

  return (
    <Pagination
      page={page}
      totalPages={totalPages}
      onPageChange={onPageChange}
      getPageHref={getPageHref}
    />
  );
}
