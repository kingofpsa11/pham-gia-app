import LoadingSpinner from './LoadingSpinner';
import EmptyState from './EmptyState';
import { Inbox } from 'lucide-react';

interface Column<T> {
  key: string;
  label: string;
  render?: (row: T) => React.ReactNode;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  data: T[];
  loading?: boolean;
  emptyMessage?: string;
}

export default function DataTable<T extends Record<string, unknown>>({
  columns,
  data,
  loading = false,
  emptyMessage = 'Không có dữ liệu',
}: DataTableProps<T>) {
  if (loading) {
    return <LoadingSpinner text="Đang tải..." />;
  }

  if (data.length === 0) {
    return <EmptyState icon={Inbox} title={emptyMessage} description="" />;
  }

  return (
    <div className="table-scroll">
      <p className="table-scroll-hint">Vuốt ngang để xem thêm cột</p>
      <table className="w-full min-w-[640px]">
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.key} className="table-header">
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-200">
          {data.map((row, rowIdx) => (
            <tr key={rowIdx} className="hover:bg-gray-50 transition-colors">
              {columns.map((col) => (
                <td key={col.key} className="table-cell">
                  {col.render ? col.render(row) : (row[col.key] as React.ReactNode)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
