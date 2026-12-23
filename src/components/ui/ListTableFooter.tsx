import Pagination from './Pagination';

export default function ListTableFooter({
  total,
  unit,
  page,
  totalPages,
  pageSize,
  onPageChange,
}: {
  total: number;
  unit: string;
  page: number;
  totalPages: number;
  pageSize: number;
  onPageChange: (page: number) => void;
}) {
  return (
    <div className="px-3 py-2 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 shrink-0">
      <div className="text-sm text-gray-500">
        Tổng {total} {unit}
        {totalPages > 1 ? ` · Trang ${page}/${totalPages}` : ''}
        {` · ${pageSize} dòng/trang`}
      </div>
      <Pagination currentPage={page} totalPages={totalPages} onPageChange={onPageChange} />
    </div>
  );
}
