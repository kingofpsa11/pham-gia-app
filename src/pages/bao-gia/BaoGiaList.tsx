import { useState, useEffect, useCallback } from 'react';
import { baoGiaApi } from '../../lib/api';
import { useToastStore } from '../../store/toast';
import { useAuthStore } from '../../store/auth';
import { useNavigate, Link } from 'react-router-dom';
import { formatDate, formatVND } from '../../lib/utils';
import SearchInput from '../../components/ui/SearchInput';
import KhachHangFilterField from '../../components/shared/KhachHangFilterField';
import ListTableFooter from '../../components/ui/ListTableFooter';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import EmptyState from '../../components/ui/EmptyState';
import { Plus, Trash2, FileText, ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
import { useFitListPageSize } from '../../hooks/useFitListPageSize';
import {
  LIST_ACTION_BTN,
  LIST_BODY_CLASS,
  LIST_DATE_CELL,
  LIST_DOC_NO_CELL_LINE,
  LIST_MONEY_CELL,
  LIST_COL_ACTION,
  LIST_COL_BG_MAU,
  LIST_COL_BG_PB,
  LIST_COL_BG_STT,
  LIST_COL_DATE,
  LIST_COL_DOC,
  LIST_COL_MONEY,
  LIST_COL_NAME,
  LIST_COL_PROJECT,
  LIST_COL_STATUS,
  LIST_PAGE_SHELL,
  LIST_TABLE_CARD,
  LIST_TABLE_CLASS,
  LIST_TABLE_MIN,
  LIST_TABLE_WRAP,
  LIST_WRAP_CELL,
  listTableMinStyle,
} from '../../lib/listTable';
import type { BaoGia, KhachHang } from '../../types';

interface BaoGiaRow extends BaoGia {
  khach_hang?: KhachHang;
  tong_thanh_toan?: number;
}

export default function BaoGiaList() {
  const navigate = useNavigate();
  const addToast = useToastStore((s) => s.addToast);
  const isAdmin = useAuthStore((s) => s.isAdmin);

  const [data, setData] = useState<BaoGiaRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const { pageSize, tableWrapRef } = useFitListPageSize({
    loading: loading && data.length === 0,
    visibleCount: data.length,
    totalCount,
  });

  const [filterKhachHang, setFilterKhachHang] = useState('');
  const [filterMauBaoGia, setFilterMauBaoGia] = useState('');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [sortBy, setSortBy] = useState('ngay_bao_gia');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [deleteTarget, setDeleteTarget] = useState<BaoGiaRow | null>(null);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize) || 1);

  const fetchBaoGia = useCallback(async () => {
    setLoading(true);
    try {
      const result = await baoGiaApi.list({
        search: search.trim() || undefined,
        khach_hang_id: filterKhachHang || undefined,
        mau_bao_gia: filterMauBaoGia || undefined,
        date_from: filterDateFrom || undefined,
        date_to: filterDateTo || undefined,
        sort_by: sortBy,
        sort_dir: sortDir,
        page: currentPage,
        limit: pageSize,
      });

      const mappedRows: BaoGiaRow[] = (result.data || []).map((r: any) => ({
        ...r,
        khach_hang: r.khach_hang ?? (r.ten_cong_ty ? { ten_cong_ty: r.ten_cong_ty } : undefined),
      }));
      setData(mappedRows);
      setTotalCount(result.total || 0);
    } catch (err) {
      console.error('Loi tai danh sach bao gia:', err);
      addToast('error', 'Không thể tải danh sách báo giá');
    } finally {
      setLoading(false);
    }
  }, [currentPage, pageSize, search, filterKhachHang, filterMauBaoGia, filterDateFrom, filterDateTo, sortBy, sortDir, addToast]);

  useEffect(() => {
    fetchBaoGia();
  }, [fetchBaoGia]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, filterKhachHang, filterMauBaoGia, filterDateFrom, filterDateTo]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  async function handleDelete() {
    if (!deleteTarget) return;
    try {
      await baoGiaApi.delete(deleteTarget.id);
      addToast('success', 'Xóa báo giá thành công');
      fetchBaoGia();
    } catch (err) {
      console.error('Loi xoa bao gia:', err);
      addToast('error', 'Không thể xóa báo giá');
    } finally {
      setDeleteTarget(null);
    }
  }

  function clearFilters() {
    setFilterKhachHang('');
    setFilterMauBaoGia('');
    setFilterDateFrom('');
    setFilterDateTo('');
  }

  const hasFilters = filterKhachHang || filterMauBaoGia || filterDateFrom || filterDateTo;

  function toggleSort(column: string) {
    setCurrentPage(1);
    if (sortBy === column) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(column);
      setSortDir(column === 'ngay_bao_gia' || column === 'tong_thanh_toan' ? 'desc' : 'asc');
    }
  }

  function SortHeader({
    column,
    label,
    align = 'left',
  }: {
    column: string;
    label: string;
    align?: 'left' | 'right';
  }) {
    const active = sortBy === column;
    const Icon = !active ? ArrowUpDown : sortDir === 'asc' ? ArrowUp : ArrowDown;
    return (
      <th className={`table-header whitespace-nowrap ${align === 'right' ? 'text-right' : ''}`}>
        <button
          type="button"
          onClick={() => toggleSort(column)}
          className={`inline-flex items-center gap-1 font-semibold hover:text-blue-700 ${
            align === 'right' ? 'ml-auto' : ''
          } ${active ? 'text-blue-700' : 'text-gray-600'}`}
          title="Sắp xếp"
        >
          {label}
          <Icon className="w-3.5 h-3.5 shrink-0" />
        </button>
      </th>
    );
  }

  return (
    <div className={LIST_PAGE_SHELL}>
      <div className="page-header shrink-0">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Báo giá</h1>
          <p className="mt-1 text-sm text-gray-500">Quản lý danh sách báo giá</p>
        </div>
        <div className="page-actions">
          <Link to="/bao-gia/tao-moi" className="btn-primary flex items-center justify-center gap-2 w-full sm:w-auto">
            <Plus className="w-4 h-4" />
            Thêm báo giá
          </Link>
        </div>
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:flex-nowrap md:items-end shrink-0">
        <div className="min-w-0 md:flex-[1.4] [&>div]:max-w-none">
          <label className="block text-xs font-medium text-gray-500 mb-1">Tìm kiếm</label>
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Tìm theo số báo giá, dự án..."
          />
        </div>
        <div className="min-w-0 md:w-[9.75rem] md:shrink-0">
          <label className="block text-xs font-medium text-gray-500 mb-1">Từ ngày</label>
          <input
            type="date"
            value={filterDateFrom}
            onChange={(e) => setFilterDateFrom(e.target.value)}
            className="input-field"
          />
        </div>
        <div className="min-w-0 md:w-[9.75rem] md:shrink-0">
          <label className="block text-xs font-medium text-gray-500 mb-1">Đến ngày</label>
          <input
            type="date"
            value={filterDateTo}
            onChange={(e) => setFilterDateTo(e.target.value)}
            className="input-field"
          />
        </div>
        <div className="min-w-0 md:flex-1">
          <label className="block text-xs font-medium text-gray-500 mb-1">Khách hàng</label>
          <KhachHangFilterField
            value={filterKhachHang}
            onChange={setFilterKhachHang}
            placeholder="Tìm khách hàng..."
            className="min-w-0 w-full"
          />
        </div>
        <div className="min-w-0 md:w-[10.5rem] md:shrink-0">
          <label className="block text-xs font-medium text-gray-500 mb-1">Mẫu báo giá</label>
          <select
            value={filterMauBaoGia}
            onChange={(e) => setFilterMauBaoGia(e.target.value)}
            className="select-field"
          >
            <option value="">Tất cả</option>
            <option value="Hapulico">Hapulico</option>
            <option value="Khac">Khác</option>
          </select>
        </div>
        {hasFilters && (
          <button
            onClick={clearFilters}
            className="btn-secondary text-sm w-full md:w-auto md:shrink-0"
          >
            Xóa bộ lọc
          </button>
        )}
      </div>

      {loading && data.length === 0 ? (
        <div className="flex-1 min-h-0 py-12 flex flex-col items-center justify-center gap-3">
          <div className="w-8 h-8 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Đang tải...</p>
        </div>
      ) : data.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="Chưa có báo giá"
          description="Bắt đầu tạo báo giá để quản lý"
          action={{ label: 'Thêm báo giá', onClick: () => navigate('/bao-gia/tao-moi') }}
        />
      ) : (
        <div className={LIST_TABLE_CARD}>
          <div className="mobile-list flex-1 min-h-0 overflow-auto p-3">
            {data.map((bg) => (
              <div
                key={bg.id}
                className="mobile-list-card"
                onClick={() => navigate(`/bao-gia/${bg.id}`)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 truncate">{bg.so_bao_gia}</p>
                    <p className="text-sm text-gray-600 truncate mt-0.5">
                      {bg.khach_hang?.ten_cong_ty || '--'}
                    </p>
                    {bg.ten_du_an && (
                      <p className="text-xs text-gray-500 truncate mt-0.5">{bg.ten_du_an}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {bg.hop_dong_id ? (
                      <span className="badge-success">Đã chuyển</span>
                    ) : (
                      <span className="badge-warning">Chưa chuyển</span>
                    )}
                    {isAdmin() && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteTarget(bg);
                        }}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50"
                        title="Xóa"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2 text-sm">
                  <span className="text-gray-500">{formatDate(bg.ngay_bao_gia)}</span>
                  <span className="font-semibold text-gray-900">
                    {formatVND(Number(bg.tong_thanh_toan) || 0)}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div ref={tableWrapRef} className={`desktop-only-table ${LIST_TABLE_WRAP}`}>
            <table className={LIST_TABLE_CLASS} style={listTableMinStyle(LIST_TABLE_MIN.baoGia)}>
              <colgroup>
                <col className={LIST_COL_BG_STT} />
                <col className={LIST_COL_DOC} />
                <col className={LIST_COL_DATE} />
                <col className={LIST_COL_NAME} />
                <col className={LIST_COL_PROJECT} />
                <col className={LIST_COL_BG_PB} />
                <col className={LIST_COL_BG_MAU} />
                <col className={LIST_COL_MONEY} />
                <col className={LIST_COL_STATUS} />
                <col className={LIST_COL_ACTION} />
              </colgroup>
              <thead>
                <tr>
                  <SortHeader column="stt" label="STT" />
                  <SortHeader column="so_bao_gia" label="Số báo giá" />
                  <SortHeader column="ngay_bao_gia" label="Ngày" />
                  <SortHeader column="ten_cong_ty" label="Khách hàng" />
                  <SortHeader column="ten_du_an" label="Dự án" />
                  <SortHeader column="phien_ban" label="Phiên bản" />
                  <SortHeader column="mau_bao_gia" label="Mẫu" />
                  <SortHeader column="tong_thanh_toan" label="Tổng (gồm thuế)" align="right" />
                  <SortHeader column="trang_thai" label="Trạng thái" />
                  <th className="table-header w-20"></th>
                </tr>
              </thead>
              <tbody className={LIST_BODY_CLASS}>
                {data.map((bg) => (
                  <tr
                    key={bg.id}
                    data-list-row=""
                    className="hover:bg-gray-50 transition-colors cursor-pointer"
                    onClick={() => navigate(`/bao-gia/${bg.id}`)}
                  >
                    <td className="table-cell text-gray-500 font-medium align-top">
                      {bg.stt ? String(bg.stt).padStart(2, '0') : '--'}
                    </td>
                    <td className={LIST_DOC_NO_CELL_LINE}>
                      <span className="text-gray-900">{bg.so_bao_gia}</span>
                    </td>
                    <td className={LIST_DATE_CELL}>{formatDate(bg.ngay_bao_gia)}</td>
                    <td className={`${LIST_WRAP_CELL} text-gray-700`}>{bg.khach_hang?.ten_cong_ty || '--'}</td>
                    <td className={`${LIST_WRAP_CELL} text-gray-700`}>{bg.ten_du_an || '--'}</td>
                    <td className="table-cell align-top">
                      <span className="badge-info">PB{bg.phien_ban}</span>
                    </td>
                    <td className="table-cell whitespace-nowrap align-top text-gray-500">{bg.mau_bao_gia || '--'}</td>
                    <td className={`${LIST_MONEY_CELL} font-medium text-gray-900`}>
                      {formatVND(Number(bg.tong_thanh_toan) || 0)}
                    </td>
                    <td className="table-cell align-top">
                      {bg.hop_dong_id ? (
                        <span className="badge-success">Đã chuyển HĐ</span>
                      ) : (
                        <span className="badge-warning">Chưa chuyển</span>
                      )}
                    </td>
                    <td className="table-cell align-middle">
                      <div className="flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
                        {isAdmin() && (
                          <button
                            onClick={() => setDeleteTarget(bg)}
                            className={`${LIST_ACTION_BTN} hover:text-red-600`}
                            title="Xóa"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ListTableFooter
            total={totalCount}
            unit="báo giá"
            page={currentPage}
            totalPages={totalPages}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
          />
        </div>
      )}

      {/* Delete Confirm Dialog */}
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}
        title="Xóa báo giá"
        description={`Bạn có chắc muốn xóa báo giá "${deleteTarget?.so_bao_gia}"? Hành động này không thể hoàn tác.`}
        onConfirm={handleDelete}
        confirmText="Xóa"
        cancelText="Hủy"
        variant="danger"
      />
    </div>
  );
}
