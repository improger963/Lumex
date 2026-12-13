import type { ComponentProps } from 'react';
import { DataTable } from './DataTable';
import { TablePagination } from './TablePagination';

type AdminTableProps<TData> = ComponentProps<typeof DataTable<TData>> & {
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    pageSizeOptions?: number[];
    onPageChange: (page: number) => void;
    onPageSizeChange?: (pageSize: number) => void;
  };
};

export function AdminTable<TData>({
  pagination,
  ...tableProps
}: AdminTableProps<TData>) {
  return (
    <div className="min-w-0 w-full space-y-4">
      <DataTable<TData> {...tableProps} />
      {pagination && <TablePagination {...pagination} />}
    </div>
  );
}
